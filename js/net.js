// ============================================================
//  Síťová vrstva.
//
//  Bezpečnostní model:
//   - každý hráč je anonymně přihlášený (Firebase Auth) a má své uid,
//   - stav hry smí zapisovat JEN hostitel (hlídají to pravidla databáze),
//   - ostatní posílají do fronty jen žádosti o akci ("chci hodit kostkou"),
//     hostitelův prohlížeč je ověří herním enginem, sám hází kostkou a zapíše výsledek,
//   - když hostitel vypadne, roli převezme jiný hráč (pravidla to dovolí jen,
//     když je původní hostitel offline).
//   - hra vyprší po ROOM_TTL bez jediné akce. Vypršelou hru smí smazat kdokoli
//     (běžící ne, hlídají to pravidla), tím se uvolní i její kód pro novou hru.
//     Mažou ji prohlížeče hráčů: při otevření starého odkazu, při zakládání hry na stejném
//     kódu a při spuštění hry (prohlížeč si pamatuje hry, ve kterých byl).
//
//  Stejné rozhraní má i lokální testovací backend (localStorage + záložky prohlížeče).
// ============================================================

const FB = '10.12.2';
export const DUP = '__dup__';
const REPLY_TIMEOUT = 15000;
// za jak dlouho bez akce hra vyprší (stejné číslo 86400000 je v database.rules.json)
export const ROOM_TTL = 24 * 60 * 60 * 1000;
// Tep hostitele: hostitel každých BEAT_EVERY zapíše čas do rooms/KÓD/beat. Když je tep starší
// než BEAT_STALE (stejné číslo 120000 je v database.rules.json), hostitel nejspíš neběží
// (uspaný mobil drží spojení, ale stránka nic nezpracuje) a roli smí převzít jiný hráč,
// i když ho databáze pořád vidí online. BEAT_STALE je s rezervou nad 1 minutou, protože
// prohlížeč smí časovače v záložce na pozadí zpomalit na jeden běh za minutu.
export const BEAT_EVERY = 20000;
export const BEAT_STALE = 120000;

// Uspání stránky (mobil v pozadí, uložení do mezipaměti při odchodu): přítomnost hned
// zrušíme, ať ostatní ví, že tu nikdo není, a po probuzení ji zase obnovíme.
function onSleep(sleep, wake) {
  const hide = (e) => (e.type !== 'pagehide' || e.persisted) && sleep();
  const show = (e) => (e.type !== 'pageshow' || e.persisted) && wake();
  document.addEventListener('freeze', hide);
  document.addEventListener('resume', show);
  addEventListener('pagehide', hide);
  addEventListener('pageshow', show);
  return () => {
    document.removeEventListener('freeze', hide);
    document.removeEventListener('resume', show);
    removeEventListener('pagehide', hide);
    removeEventListener('pageshow', show);
  };
}

// čas poslední akce ve hře (u her z doby před zavedením expirace jen čas založení)
export function lastActivity(meta, active) {
  return Math.max((meta && meta.created) || 0, active || 0);
}

// Seznam členů místnosti pro pravidla databáze (jen členové smí převzít roli hostitele).
// Vyhození hráči v něm nejsou, i když ve stavu hry zůstávají jako vyřazení.
// V týmové hře jsou lidé v s.members (v s.players jsou týmy) a místo true mají id týmu –
// podle něj pravidla pouští ke čtení týmového chatu (rooms/KÓD/tchat/ID_TÝMU) jen členy týmu.
function membersOf(s) {
  const banned = new Set(s.banned || []);
  const team = Array.isArray(s.members) && s.phase !== 'lobby';
  const people = team ? s.members : s.players;
  return Object.fromEntries(people.filter((p) => !banned.has(p.id)).map((p) => [p.id, team ? p.team : true]));
}

// Zápisy mimo stav hry, které engine připravil v s._write (týmový chat). Do stavu nepatří.
function takeWrites(s) {
  const w = s && s._write;
  if (s) delete s._write;
  return w && typeof w === 'object' ? w : null;
}

export async function makeBackend({ local, config }) {
  if (local) return localBackend();
  if (!config || !config.apiKey || !config.databaseURL) throw new Error('NOCONFIG');
  return firebaseBackend(config);
}

// ---------------- Firebase ----------------
async function firebaseBackend(config) {
  const [appM, authM, db_] = await Promise.all([
    import(`https://www.gstatic.com/firebasejs/${FB}/firebase-app.js`),
    import(`https://www.gstatic.com/firebasejs/${FB}/firebase-auth.js`),
    import(`https://www.gstatic.com/firebasejs/${FB}/firebase-database.js`),
  ]);
  const app = appM.initializeApp(config);
  const auth = authM.getAuth(app);
  // počkáme, až se obnoví případné předchozí přihlášení (stejné uid po obnovení stránky)
  const existing = await new Promise((res) => {
    const off = authM.onAuthStateChanged(auth, (u) => {
      off();
      res(u);
    });
  });
  const user = existing || (await authM.signInAnonymously(auth)).user;
  const uid = user.uid;

  const db = db_.getDatabase(app);
  const { ref, onValue, onChildAdded, runTransaction, set, update, push, remove, onDisconnect } = db_;
  const { serverTimestamp, get } = db_;
  const R = (code, path = '') => ref(db, `rooms/${code}${path ? '/' + path : ''}`);
  const pending = new Map();
  // odchylka hodin zařízení od serveru, ať expirace nezávisí na špatně nastaveném čase
  let offset = 0;
  onValue(ref(db, '.info/serverTimeOffset'), (snap) => (offset = Number(snap.val()) || 0));
  const now = () => Date.now() + offset;

  // smaže celou hru i s přítomností hráčů; pravidla to dovolí jen u vypršelé hry
  async function dropRoom(code) {
    try {
      await update(ref(db), { [`rooms/${code}`]: null, [`presence/${code}`]: null });
      return true;
    } catch {
      return false;
    }
  }

  return {
    kind: 'firebase',
    uid,
    now,
    dropRoom,

    // hlásí ztrátu a obnovení spojení se serverem
    onConnection: (cb) => onValue(ref(db, '.info/connected'), (snap) => cb(snap.val() === true)),

    async createRoom(code, state) {
      await dropRoom(code); // když kód patří vypršelé hře, uvolní ho; běžící hru pravidla smazat nedovolí
      try {
        await set(R(code, 'meta'), { hostUid: uid, created: serverTimestamp() });
      } catch (e) {
        return false; // kód má běžící hra
      }
      await set(R(code, 'active'), serverTimestamp()).catch(() => {});
      await set(R(code, 'beat'), serverTimestamp()).catch(() => {});
      await set(R(code, 'members'), { [uid]: true });
      await set(R(code, 'state'), { s: JSON.stringify(state), v: 1 });
      return true;
    },

    watchRoom(code, h) {
      const offs = [];
      offs.push(
        onValue(
          R(code, 'state'),
          (snap) => {
            const v = snap.val();
            h.onState(v ? JSON.parse(v.s) : null);
          },
          (e) => h.onError && h.onError(e)
        )
      );
      offs.push(onValue(R(code, 'meta'), (snap) => h.onMeta(snap.val())));
      offs.push(onValue(R(code, 'active'), (snap) => h.onActive(snap.val())));
      offs.push(onValue(R(code, 'beat'), (snap) => h.onBeat && h.onBeat(snap.val()), () => {}));
      offs.push(onValue(ref(db, `presence/${code}`), (snap) => h.onPresence(snap.val() || {})));
      offs.push(
        onValue(R(code, `replies/${uid}`), (snap) => {
          const r = snap.val();
          if (r && pending.has(r.id)) {
            pending.get(r.id)(r.err || null);
            pending.delete(r.id);
          }
        })
      );
      const mine = ref(db, `presence/${code}/${uid}`);
      let asleep = false;
      const here = () =>
        onDisconnect(mine)
          .remove()
          .then(() => !asleep && set(mine, true))
          .catch(() => {});
      offs.push(
        onValue(ref(db, '.info/connected'), (snap) => {
          if (snap.val() === true) here();
        })
      );
      offs.push(
        onSleep(
          () => {
            asleep = true;
            remove(mine).catch(() => {});
          },
          () => {
            asleep = false;
            here();
          }
        )
      );
      return () => {
        offs.forEach((f) => f());
        remove(mine).catch(() => {});
      };
    },

    // pošle žádost o akci a počká na odpověď hostitele (null = OK, jinak text chyby)
    async send(code, action) {
      const r = push(R(code, 'actions'));
      const id = r.key;
      const answer = new Promise((res) => {
        pending.set(id, res);
        setTimeout(() => {
          if (!pending.has(id)) return;
          pending.delete(id);
          remove(r).catch(() => {});
          res('Hostitel neodpovídá. Zkus to prosím za chvíli znovu.');
        }, REPLY_TIMEOUT);
      });
      try {
        await set(r, { uid, a: JSON.stringify(action), t: Date.now() });
      } catch (e) {
        pending.delete(id);
        return 'Akci se nepodařilo odeslat: ' + e.message;
      }
      return answer;
    },

    // --- jen pro hostitele ---
    hostListen(code, cb) {
      return onChildAdded(
        R(code, 'actions'),
        (snap) => {
          const v = snap.val();
          if (v) cb(snap.key, v.uid, v.a);
        },
        (e) => console.warn('hostListen', e)
      );
    },

    async hostProcess(code, id, actor, fn) {
      let err = null;
      let newState = null;
      let writes = null;
      await runTransaction(
        R(code, 'state'),
        (cur) => {
          err = null;
          newState = null;
          writes = null;
          if (cur === null) return null; // cache ještě není načtená – server transakci zopakuje
          const s = JSON.parse(cur.s);
          const res = fn(s);
          if (res === DUP) return;
          if (res) {
            err = String(res);
            return;
          }
          writes = takeWrites(s);
          newState = s;
          return { s: JSON.stringify(s), v: (cur.v || 0) + 1 };
        },
        { applyLocally: false }
      );
      const upd = {
        [`actions/${id}`]: null,
        [`replies/${actor}`]: { id, err: err || null, t: Date.now() },
      };
      if (newState) upd.members = membersOf(newState);
      // týmový chat zvlášť: bez nahraných pravidel s uzlem "tchat" by jinak neprošel ani tah
      if (writes) await update(R(code), writes).catch((e) => console.warn('tchat', e));
      await update(R(code), upd);
      // čas poslední akce (jen po provedené akci, cizí neplatné žádosti hru naživu neudrží);
      // zvlášť, aby tah nerozbila ještě nenahraná pravidla bez uzlu "active"
      if (newState) set(R(code, 'active'), serverTimestamp()).catch(() => {});
    },

    // Týmový chat: zprávy jen pro členy týmu (pravidla databáze ostatní nepustí).
    // Seznam členů (members) hostitel zapisuje až po stavu hry, takže první čtení po spuštění
    // hry nebo po přidání do týmu může pravidla ještě odmítnout – pak to zkusíme znovu.
    watchTeamChat(code, team, cb) {
      let off = null;
      let timer = null;
      let tries = 0;
      let done = false;
      const sub = () => {
        off = onValue(
          R(code, `tchat/${team}`),
          (snap) => {
            tries = 0;
            cb(Object.values(snap.val() || {}));
          },
          (e) => {
            off = null;
            if (done) return;
            if (++tries > 8) return console.warn('tchat', e);
            timer = setTimeout(sub, Math.min(15000, 1000 * tries));
          }
        );
      };
      sub();
      return () => {
        done = true;
        clearTimeout(timer);
        if (off) off();
      };
    },

    // převzetí role hostitele; tep se zapíše zároveň, ať ji hned nepřebírá někdo další
    async claimHost(code, created) {
      try {
        await update(R(code), { meta: { hostUid: uid, created }, beat: serverTimestamp() });
        return true;
      } catch (e) {
        // pravidla bez uzlu "beat" (ještě nenahraná): převzetí aspoň bez tepu
        try {
          await set(R(code, 'meta'), { hostUid: uid, created });
          return true;
        } catch {
          return false;
        }
      }
    },

    // tep hostitele (viz BEAT_EVERY)
    beat(code) {
      return set(R(code, 'beat'), serverTimestamp()).catch(() => {});
    },

    // z daných her smaže vypršelé; vrací kódy her, které už neexistují
    async sweep(codes) {
      const gone = [];
      await Promise.all(
        codes.map(async (c) => {
          try {
            const [m, a] = await Promise.all([get(R(c, 'meta')), get(R(c, 'active'))]);
            if (!m.exists()) gone.push(c);
            else if (now() - lastActivity(m.val(), a.val()) > ROOM_TTL && (await dropRoom(c))) gone.push(c);
          } catch {}
        })
      );
      return gone;
    },
  };
}

// ---------------- Lokální testovací režim ----------------
function localBackend() {
  let uid = null;
  try {
    uid = sessionStorage.getItem('ds_local_uid');
    if (!uid) {
      uid = 'L' + Math.random().toString(36).slice(2, 12);
      sessionStorage.setItem('ds_local_uid', uid);
    }
  } catch {
    uid = 'L' + Math.random().toString(36).slice(2, 12);
  }

  const K = (c, k) => `ds:${c}:${k}`;
  const rd = (k) => {
    try {
      const v = localStorage.getItem(k);
      return v ? JSON.parse(v) : null;
    } catch {
      return null;
    }
  };
  const listeners = new Set();
  const fire = (key, val) => {
    for (const l of listeners) if (key.startsWith(l.prefix)) l.cb(key, val);
  };
  const wr = (k, v) => {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, JSON.stringify(v));
    fire(k, v);
  };
  const on = (prefix, cb) => {
    const l = { prefix, cb };
    listeners.add(l);
    return () => listeners.delete(l);
  };
  window.addEventListener('storage', (e) => {
    if (!e.key) return;
    let v = null;
    try {
      v = e.newValue ? JSON.parse(e.newValue) : null;
    } catch {}
    fire(e.key, v);
  });
  const pending = new Map();
  const online = (c, who) => Date.now() - (Number(localStorage.getItem(K(c, 'pres:' + who))) || 0) < 6000;
  // napodobuje pravidla databáze: smazat jde jen vypršelou (nebo neúplnou) hru
  const dropRoom = async (c) => {
    const m = rd(K(c, 'meta'));
    if (m && Date.now() - lastActivity(m, rd(K(c, 'active'))) <= ROOM_TTL) return false;
    const pre = `ds:${c}:`;
    const keys = [];
    for (let k = 0; k < localStorage.length; k++) {
      const key = localStorage.key(k);
      if (key && key.startsWith(pre)) keys.push(key);
    }
    keys.forEach((k) => wr(k, null));
    return true;
  };

  return {
    kind: 'local',
    uid,
    now: () => Date.now(),
    dropRoom,

    async createRoom(c, state) {
      await dropRoom(c);
      if (rd(K(c, 'meta'))) return false;
      wr(K(c, 'meta'), { hostUid: uid, created: Date.now() });
      wr(K(c, 'active'), Date.now());
      wr(K(c, 'beat'), Date.now());
      wr(K(c, 'members'), { [uid]: true });
      wr(K(c, 'state'), { s: JSON.stringify(state), v: 1 });
      return true;
    },

    watchRoom(c, h) {
      const offs = [];
      let sig = null;
      const emitState = () => {
        const v = rd(K(c, 'state'));
        h.onState(v ? JSON.parse(v.s) : null);
      };
      const emitMeta = () => h.onMeta(rd(K(c, 'meta')));
      const emitActive = () => h.onActive(rd(K(c, 'active')));
      const emitPres = () => {
        const out = {};
        const pre = K(c, 'pres:');
        for (let k = 0; k < localStorage.length; k++) {
          const key = localStorage.key(k);
          if (key && key.startsWith(pre) && online(c, key.slice(pre.length))) out[key.slice(pre.length)] = true;
        }
        const ns = Object.keys(out).sort().join(',');
        if (ns !== sig) {
          sig = ns;
          h.onPresence(out);
        }
      };
      offs.push(on(K(c, 'state'), emitState));
      offs.push(on(K(c, 'meta'), emitMeta));
      offs.push(on(K(c, 'active'), emitActive));
      offs.push(on(K(c, 'beat'), () => h.onBeat && h.onBeat(rd(K(c, 'beat')))));
      offs.push(on(K(c, 'pres:'), emitPres));
      offs.push(
        on(K(c, 'rep:' + uid), (k, r) => {
          if (r && pending.has(r.id)) {
            pending.get(r.id)(r.err || null);
            pending.delete(r.id);
          }
        })
      );
      let asleep = false;
      const beat = () => {
        if (!asleep) localStorage.setItem(K(c, 'pres:' + uid), String(Date.now()));
        emitPres();
      };
      const bye = () => localStorage.removeItem(K(c, 'pres:' + uid));
      // uspaná stránka (stejně jako ve Firebase větvi) se ohlásí jako offline
      offs.push(
        onSleep(
          () => {
            asleep = true;
            bye();
            emitPres();
          },
          () => {
            asleep = false;
            beat();
          }
        )
      );
      beat();
      const t = setInterval(beat, 2000);
      window.addEventListener('beforeunload', bye);
      setTimeout(() => {
        emitMeta();
        emitActive();
        if (h.onBeat) h.onBeat(rd(K(c, 'beat')));
        emitState();
      });
      return () => {
        offs.forEach((f) => f());
        clearInterval(t);
        bye();
        window.removeEventListener('beforeunload', bye);
      };
    },

    async send(c, action) {
      const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      const answer = new Promise((res) => {
        pending.set(id, res);
        setTimeout(() => {
          if (!pending.has(id)) return;
          pending.delete(id);
          localStorage.removeItem(K(c, 'act:' + id));
          res('Hostitel neodpovídá. Zkus to prosím za chvíli znovu.');
        }, REPLY_TIMEOUT);
      });
      wr(K(c, 'act:' + id), { uid, a: JSON.stringify(action), t: Date.now() });
      return answer;
    },

    hostListen(c, cb) {
      const pre = K(c, 'act:');
      const seen = new Set();
      const got = (key, v) => {
        if (!v) return;
        const id = key.slice(pre.length);
        if (seen.has(id)) return;
        seen.add(id);
        cb(id, v.uid, v.a);
      };
      const keys = [];
      for (let k = 0; k < localStorage.length; k++) {
        const key = localStorage.key(k);
        if (key && key.startsWith(pre)) keys.push(key);
      }
      keys.sort().forEach((k) => got(k, rd(k)));
      return on(pre, got);
    },

    async hostProcess(c, id, actor, fn) {
      const cur = rd(K(c, 'state'));
      let err = null;
      let newState = null;
      if (cur) {
        const s = JSON.parse(cur.s);
        const res = fn(s);
        if (res && res !== DUP) err = String(res);
        else if (!res) {
          const writes = takeWrites(s);
          newState = s;
          wr(K(c, 'state'), { s: JSON.stringify(s), v: cur.v + 1 });
          // napodobuje zápis do rooms/KÓD/tchat/...: jeden klíč na tým s objektem {n: zpráva}
          for (const [path, val] of Object.entries(writes || {})) {
            const [root, team, n] = path.split('/');
            if (root !== 'tchat') continue;
            if (!team) {
              for (let k = localStorage.length - 1; k >= 0; k--) {
                const key = localStorage.key(k);
                if (key && key.startsWith(K(c, 'tchat:'))) wr(key, null);
              }
              continue;
            }
            const box = rd(K(c, 'tchat:' + team)) || {};
            if (val === null) delete box[n];
            else box[n] = val;
            wr(K(c, 'tchat:' + team), box);
          }
        }
      } else err = 'Hra neexistuje.';
      wr(K(c, 'act:' + id), null);
      if (newState) wr(K(c, 'members'), membersOf(newState));
      wr(K(c, 'rep:' + actor), { id, err, t: Date.now() });
      if (newState) wr(K(c, 'active'), Date.now());
    },

    watchTeamChat(c, team, cb) {
      const key = K(c, 'tchat:' + team);
      const emit = () => cb(Object.values(rd(key) || {}));
      const off = on(key, emit);
      setTimeout(emit);
      return off;
    },

    // napodobuje pravidla databáze: převzít lze jen, když je hostitel offline (nebo mu
    // dlouho netluče srdce) a já jsem hráč
    async claimHost(c, created) {
      const m = rd(K(c, 'meta'));
      const members = rd(K(c, 'members')) || {};
      const beat = rd(K(c, 'beat'));
      const stale = typeof beat === 'number' && Date.now() - beat > BEAT_STALE;
      if (!m || (online(c, m.hostUid) && !stale) || !members[uid]) return false;
      wr(K(c, 'meta'), { hostUid: uid, created: m.created });
      wr(K(c, 'beat'), Date.now());
      return true;
    },

    beat(c) {
      const m = rd(K(c, 'meta'));
      if (m && m.hostUid === uid) wr(K(c, 'beat'), Date.now());
    },

    async sweep(codes) {
      const gone = [];
      for (const c of codes) if (await dropRoom(c)) gone.push(c);
      return gone;
    },
  };
}
