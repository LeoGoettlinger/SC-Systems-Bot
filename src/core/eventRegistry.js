/** Track client.on listeners per module so hot-reload can remove them. */
const moduleListeners = new Map();

function bindModuleEvents(client, moduleId, registerFn) {
  removeModuleEvents(client, moduleId);
  const bag = [];
  const proxy = new Proxy(client, {
    get(target, prop) {
      if (prop === "on") {
        return (event, listener) => {
          bag.push({ event, listener });
          return target.on(event, listener);
        };
      }
      if (prop === "once") {
        return (event, listener) => {
          bag.push({ event, listener });
          return target.once(event, listener);
        };
      }
      return target[prop];
    },
  });
  registerFn(proxy);
  moduleListeners.set(moduleId, bag);
}

function removeModuleEvents(client, moduleId) {
  for (const { event, listener } of moduleListeners.get(moduleId) || []) {
    client.off(event, listener);
  }
  moduleListeners.delete(moduleId);
}

module.exports = { bindModuleEvents, removeModuleEvents };
