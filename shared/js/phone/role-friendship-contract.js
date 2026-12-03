// role-friendship-contract — friendship scope contract between roles.
// Version: 20261202friend1

(function () {
  const STORAGE_KEY = 'role_friendships';

  function readAll() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw) || {};
    } catch (_) {}
    return {};
  }

  function writeAll(map) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(map || {}));
    } catch (_) {}
  }

  function isFriend(roleA, roleB) {
    if (!roleA || !roleB || roleA === roleB) return false;
    const map = readAll();
    const keyA = [roleA, roleB].sort().join('|');
    const keyB = [roleB, roleA].sort().join('|');
    const entry = map[keyA] || map[keyB];
    return !!(entry && entry.status === 'active');
  }

  function setFriend(roleA, roleB, active) {
    const map = readAll();
    const key = [roleA, roleB].sort().join('|');
    if (active === false) {
      delete map[key];
    } else {
      map[key] = { status: 'active', since: Date.now() };
    }
    writeAll(map);
  }

  window.RoleFriendshipContract = { isFriend, setFriend, readAll, writeAll };
})();
