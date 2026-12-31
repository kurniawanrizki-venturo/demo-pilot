// Global profile registry for Demo Pilot.
// Loads profile JSON files listed in profiles/index.json at extension startup.
(function (root) {
  const profiles = new Map();
  const order = [];
  let loadPromise = null;

  const DemoPilot = {
    registerProfile(profile) {
      if (!profile || !profile.id) {
        throw new Error('DemoPilot.registerProfile: profile.id is required');
      }
      if (!profiles.has(profile.id)) order.push(profile.id);
      profiles.set(profile.id, profile);
      return profile;
    },

    async loadProfiles() {
      if (loadPromise) return loadPromise;
      loadPromise = (async () => {
        const indexUrl = browser.runtime.getURL('profiles/index.json');
        const indexRes = await fetch(indexUrl);
        if (!indexRes.ok) {
          throw new Error(`Failed to load profiles/index.json (${indexRes.status})`);
        }
        const ids = await indexRes.json();
        if (!Array.isArray(ids)) {
          throw new Error('profiles/index.json must be an array of profile IDs');
        }
        profiles.clear();
        order.length = 0;
        for (const id of ids) {
          const url = browser.runtime.getURL(`profiles/${id}/profile.json`);
          const res = await fetch(url);
          if (!res.ok) {
            throw new Error(`Failed to load profile "${id}" (${res.status})`);
          }
          const profile = await res.json();
          DemoPilot.registerProfile(profile);
        }
        return DemoPilot.listProfiles();
      })();
      return loadPromise;
    },

    getProfile(id) {
      if (id && profiles.has(id)) return profiles.get(id);
      return order.length ? profiles.get(order[0]) : null;
    },

    listProfiles() {
      return order.map(id => profiles.get(id));
    },

    defaultAppKey(profile) {
      const keys = Object.keys((profile && profile.apps) || {});
      return keys[0] || 'app';
    },
  };

  root.DemoPilot = DemoPilot;
})(typeof globalThis !== 'undefined' ? globalThis : this);
