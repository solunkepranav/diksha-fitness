function toPostgresSql(sql) {
  let out = '';
  let idx = 0;
  let inSingle = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'" && sql[i - 1] !== '\\') {
      inSingle = !inSingle;
      out += ch;
      continue;
    }
    if (!inSingle && ch === '?') {
      idx += 1;
      out += `$${idx}`;
    } else {
      out += ch;
    }
  }
  return out;
}

function createSqliteAdapter(sqliteDb) {
  let txDepth = 0;

  const adapter = {
    dialect: 'sqlite',
    raw: sqliteDb,
    prepare(sql) {
      return sqliteDb.prepare(sql);
    },
    async get(sql, params = []) {
      return sqliteDb.prepare(sql).get(...params);
    },
    async all(sql, params = []) {
      return sqliteDb.prepare(sql).all(...params);
    },
    async run(sql, params = []) {
      const info = sqliteDb.prepare(sql).run(...params);
      return { changes: info.changes };
    },
    async exec(sql) {
      sqliteDb.exec(sql);
    },
    async transaction(fn) {
      if (txDepth > 0) {
        return fn(adapter);
      }
      txDepth += 1;
      sqliteDb.exec('BEGIN IMMEDIATE');
      try {
        const res = await fn(adapter);
        sqliteDb.exec('COMMIT');
        return res;
      } catch (err) {
        try {
          sqliteDb.exec('ROLLBACK');
        } catch {
          // ignore rollback error
        }
        throw err;
      } finally {
        txDepth -= 1;
      }
    },
    async close() {
      sqliteDb.close();
    },
  };

  return adapter;
}

function createPostgresAdapter(pool) {
  function makeRunner(client) {
    return {
      dialect: 'postgres',
      async get(sql, params = []) {
        const res = await client.query(toPostgresSql(sql), params);
        return res.rows[0];
      },
      async all(sql, params = []) {
        const res = await client.query(toPostgresSql(sql), params);
        return res.rows;
      },
      async run(sql, params = []) {
        const res = await client.query(toPostgresSql(sql), params);
        return { changes: res.rowCount || 0 };
      },
      async exec(sql) {
        await client.query(sql);
      },
      async transaction(fn) {
        return fn(makeRunner(client));
      },
    };
  }

  const root = {
    dialect: 'postgres',
    pool,
    async get(sql, params = []) {
      const res = await pool.query(toPostgresSql(sql), params);
      return res.rows[0];
    },
    async all(sql, params = []) {
      const res = await pool.query(toPostgresSql(sql), params);
      return res.rows;
    },
    async run(sql, params = []) {
      const res = await pool.query(toPostgresSql(sql), params);
      return { changes: res.rowCount || 0 };
    },
    async exec(sql) {
      await pool.query(sql);
    },
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const res = await fn(makeRunner(client));
        await client.query('COMMIT');
        return res;
      } catch (err) {
        try {
          await client.query('ROLLBACK');
        } catch {
          // ignore rollback error
        }
        throw err;
      } finally {
        client.release();
      }
    },
    async close() {
      await pool.end();
    },
  };

  return root;
}

module.exports = {
  toPostgresSql,
  createSqliteAdapter,
  createPostgresAdapter,
};
