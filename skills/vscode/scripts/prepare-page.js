// Run in the VS Code page. Trusts the folder in the address (only that one) and, on first use, copies in the
// exported desktop settings. Web VS Code keeps both in browser storage. Returns "ready", or "reload" if the
// page has to be reloaded. FORCE true copies the settings again.
(async (force, stateDir) => {
  const open = (name) =>
    new Promise((resolve, reject) => {
      const req = indexedDB.open(name);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  const run = (db, store, mode, fn) =>
    new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const req = fn(tx.objectStore(store));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  let changed = false;

  const files = await open("vscode-web-db");
  try {
    const store = "vscode-userdata-store";
    if (force || !(await run(files, store, "readonly", (s) => s.getKey("/User/settings.json")))) {
      for (const name of ["settings.json", "keybindings.json"]) {
        const url = "/vscode-remote-resource?path=" + encodeURIComponent(stateDir + "/" + name);
        const res = await fetch(url, { cache: "no-store" });
        if (!res.ok) throw new Error(name + ": HTTP " + res.status);
        const bytes = new Uint8Array(await res.arrayBuffer());
        await run(files, store, "readwrite", (s) => s.put(bytes, "/User/" + name));
      }
      changed = true;
    }
  } finally {
    files.close();
  }

  const folder = new URLSearchParams(location.search).get("folder");
  const state = await open("vscode-web-state-db-global-shared");
  try {
    const key = "content.trust.model.key";
    const trust = JSON.parse((await run(state, "ItemTable", "readonly", (s) => s.get(key))) || "{}");
    const list = trust.uriTrustInfo || [];
    if (folder && !list.some((t) => t.trusted && t.uri.path === folder && t.uri.authority === location.host)) {
      const uri = { $mid: 1, scheme: "vscode-remote", authority: location.host, path: folder };
      trust.uriTrustInfo = [...list, { uri, trusted: true }];
      await run(state, "ItemTable", "readwrite", (s) => s.put(JSON.stringify(trust), key));
      changed = true;
    }
  } finally {
    state.close();
  }
  return changed ? "reload" : "ready";
})(FORCE, "STATE_DIR");
