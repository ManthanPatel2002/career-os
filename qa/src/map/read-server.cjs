// Reads the server's own description of itself: every route with its input rule, the names of its collections and unique fields.
// Runs as a program of its own, with made-up surroundings, and never starts the server or opens a database.
const { join } = require('node:path');
const api = process.argv[2];
const need = (p) => require(join(api, p));
require(require.resolve('reflect-metadata', { paths: [api] }));
const zod = require(require.resolve('zod', { paths: [api] }));
const VERBS = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'ALL', 'OPTIONS', 'HEAD', 'SEARCH'];
const KINDS = { 3: 'body', 4: 'query', 5: 'param', 8: 'file', 9: 'files' };
const list = (x) => (Array.isArray(x) ? x : [x]);
const clean = (...parts) => `/${parts.flatMap((p) => String(p ?? '').split('/')).filter(Boolean).join('/')}`;

const seen = new Set();
const controllers = new Set();
const owner = new Map();
(function walk(m) {
  const mod = m?.forwardRef ? m.forwardRef() : (m?.module ?? m);
  if (!mod || seen.has(mod)) return;
  seen.add(mod);
  for (const c of [...(Reflect.getMetadata('controllers', mod) ?? []), ...(m.controllers ?? [])]) { controllers.add(c); owner.set(c, mod); }
  for (const i of [...(Reflect.getMetadata('imports', mod) ?? []), ...(m.imports ?? [])]) walk(i);
})(need('dist/app.module.js').AppModule);

const { MODELS } = need('dist/database/schemas.js');
const where = new Map();
for (const [file, m] of Object.entries(require.cache)) if (file.includes('/dist/')) for (const v of Object.values(m.exports ?? {})) if (typeof v === 'function' && !where.has(v)) where.set(v, file.split('/dist/')[1].replace(/\.js$/, '.ts'));

const routes = [];
let handlers = 0;
for (const c of controllers) {
  const bases = list(Reflect.getMetadata('path', c));
  for (const name of Object.getOwnPropertyNames(c.prototype)) {
    const h = name === 'constructor' ? null : Object.getOwnPropertyDescriptor(c.prototype, name)?.value;
    if (typeof h !== 'function' || !Reflect.hasMetadata('path', h)) continue;
    handlers++;
    const args = Reflect.getMetadata('__routeArguments__', c, name) ?? {};
    const inputs = Object.entries(args).map(([k, a]) => {
      const kind = KINDS[k.split(':')[0]];
      if (!kind) return null;
      const rule = (a.pipes ?? []).map((p) => p?.schema ?? Object.values(p ?? {}).find((v) => typeof v?.safeParse === 'function')).find((s) => typeof s?.safeParse === 'function');
      let schema = null;
      if (rule) try { schema = zod.z.toJSONSchema(rule, { io: 'input', unrepresentable: 'any' }); } catch (e) { schema = { unreadable: String(e.message).slice(0, 200) }; }
      return { kind, name: typeof a.data === 'string' ? a.data : null, id: (a.pipes ?? []).some((p) => p?.name === 'ObjectIdPipe' || p?.constructor?.name === 'ObjectIdPipe'), schema };
    }).filter(Boolean);
    const meta = (k) => Reflect.getMetadata(k, h) ?? Reflect.getMetadata(k, c);
    for (const base of bases) for (const path of list(Reflect.getMetadata('path', h)))
      routes.push({ method: VERBS[Reflect.getMetadata('method', h) ?? 0], path: clean(base, path), handler: `${c.name}.${name}`, file: `apps/api/src/${where.get(c) ?? where.get(owner.get(c)) ?? ''}`, public: !!meta('isPublic'), whenLocked: !!meta('whenLocked'), tokenScope: meta('tokenScope') ?? null, inputs });
  }
}
const collections = MODELS.map((m) => ({
  model: m.name, collection: m.schema.options.collection ?? null, fields: Object.keys(m.schema.paths).filter((p) => !p.startsWith('_')), perPerson: !!m.schema.paths.userId,
  refs: Object.entries(m.schema.paths).flatMap(([p, t]) => { const ref = t.options?.ref ?? t.caster?.options?.ref; return ref ? [{ field: p, to: ref }] : []; }),
  unique: m.schema.indexes().filter(([, o]) => o?.unique).map(([k]) => Object.keys(k)), endsAfter: m.schema.indexes().filter(([, o]) => o?.expireAfterSeconds !== undefined).map(([k]) => Object.keys(k)[0]),
}));
process.stdout.write(JSON.stringify({ controllers: controllers.size, handlers, modules: seen.size, routes, collections }), () => process.exit(0));
