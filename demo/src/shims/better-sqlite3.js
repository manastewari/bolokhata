// better-sqlite3 API on top of sql.js (in-browser SQLite) for the web demo
let SQL = null;
export function setSqlJs(s) { SQL = s; }
let saved = null;
export function setInitialBytes(b) { saved = b; }
const norm = (args) => args.map((a) => (a === undefined ? null : typeof a === 'boolean' ? (a ? 1 : 0) : typeof a === 'bigint' ? Number(a) : a));

export default class Database {
  constructor() { this.db = saved ? new SQL.Database(saved) : new SQL.Database(); saved = null; this.depth = 0; Database.current = this; }
  pragma() { /* WAL etc. not applicable */ }
  exec(sql) { this.db.exec(sql); }
  close() { this.db.close(); }
  prepare(sql) {
    const db = this.db;
    const self = this;
    return {
      run(...args) {
        db.run(sql, norm(args));
        const changes = db.getRowsModified();
        const r = db.exec('SELECT last_insert_rowid()');
        self.dirty = true;
        return { changes, lastInsertRowid: r[0]?.values[0][0] ?? 0 };
      },
      get(...args) {
        const st = db.prepare(sql);
        try { st.bind(norm(args)); return st.step() ? st.getAsObject() : undefined; } finally { st.free(); }
      },
      all(...args) {
        const st = db.prepare(sql);
        const out = [];
        try { st.bind(norm(args)); while (st.step()) out.push(st.getAsObject()); } finally { st.free(); }
        return out;
      },
    };
  }
  transaction(fn) {
    return (...a) => {
      const sp = 'sp' + this.depth++;
      this.db.exec(`SAVEPOINT ${sp}`);
      try { const r = fn(...a); this.db.exec(`RELEASE ${sp}`); return r; }
      catch (e) { this.db.exec(`ROLLBACK TO ${sp}; RELEASE ${sp}`); throw e; }
      finally { this.depth--; }
    };
  }
  export() { return this.db.export(); }
}
