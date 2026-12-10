// The app's single entry point for AI. Everything else imports from here.
//   createAi({ dataDir, resources, appDir, store, log }) → { run(task, input), status(), saveKeys(), test() }
import path from 'node:path';
import { LlmRouter } from './router.js';
import { readShipped, resolve, KNOWN } from './config.js';
import { runTask, TASKS, FOCUS } from './tasks.js';

export { FOCUS };

export function createAi({ dataDir, resources, appDir, store, log = () => {} }) {
  let shipped = readShipped([resources, appDir]);
  const providers = () => resolve(shipped, store.getLlm());
  const router = new LlmRouter({ providers, stateFile: path.join(dataDir, 'ai-health.json'), log });
  return {
    tasks: Object.keys(TASKS),
    run: (task, input, opts) => runTask(router, task, input, opts),
    async status() {
      const list = await router.status();
      const dev = store.getLlm() || {};
      return { enabled: dev.enabled !== false, providers: list, shippedFrom: shipped._file || null, known: Object.entries(KNOWN).map(([id, k]) => ({ id, name: k.name })) };
    },
    /** Teacher adds or removes their own key (device only). */
    saveKey({ provider, key, remove }) {
      if (!KNOWN[provider]) throw Object.assign(new Error('Unknown provider'), { status: 400 });
      const dev = store.getLlm() || { providers: [] };
      dev.providers ||= [];
      let p = dev.providers.find((x) => x.id === provider);
      if (!p) { p = { id: provider, keys: [] }; dev.providers.push(p); }
      if (remove) p.keys = p.keys.filter((k) => !k.endsWith(remove));
      else {
        const k = String(key || '').trim();
        if (!/^[\w-]{20,200}$/.test(k)) throw Object.assign(new Error('That does not look like an API key.'), { status: 400 });
        if (!p.keys.includes(k)) p.keys.unshift(k);
      }
      store.setLlm(dev);
      router.resetHealth();
    },
    setEnabled(on) {
      const dev = store.getLlm() || { providers: [] };
      dev.enabled = !!on;
      store.setLlm(dev);
    },
    enabled() { return (store.getLlm() || {}).enabled !== false; },
    async test() {
      return router.chat([{ role: 'user', content: 'Reply with the JSON {"ok": true}' }], { json: true, maxTokens: 30, temperature: 0, noCache: true });
    },
    reload() { shipped = readShipped([resources, appDir]); router.resetHealth(); },
  };
}
