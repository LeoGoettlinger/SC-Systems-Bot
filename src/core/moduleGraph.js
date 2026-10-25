function topologicalSort(nodes, edges) {
  const graph = new Map();
  const inDegree = new Map();

  for (const node of nodes) {
    graph.set(node, []);
    inDegree.set(node, 0);
  }

  for (const [from, to] of edges) {
    if (!graph.has(from) || !graph.has(to)) continue;
    graph.get(from).push(to);
    inDegree.set(to, inDegree.get(to) + 1);
  }

  const queue = [];
  for (const [node, degree] of inDegree) {
    if (degree === 0) queue.push(node);
  }

  const result = [];
  while (queue.length > 0) {
    const node = queue.shift();
    result.push(node);
    for (const neighbor of graph.get(node)) {
      inDegree.set(neighbor, inDegree.get(neighbor) - 1);
      if (inDegree.get(neighbor) === 0) {
        queue.push(neighbor);
      }
    }
  }

  if (result.length !== nodes.length) {
    const remaining = nodes.filter(n => !result.includes(n));
    throw new Error(`Circular dependency detected: ${remaining.join(' -> ')}`);
  }

  return result;
}

function buildDependencyGraph(moduleConfigs) {
  const nodes = [];
  const edges = [];

  for (const [id, config] of Object.entries(moduleConfigs)) {
    if (!config.enabled) continue;
    nodes.push(id);
    const depends = config.depends || [];
    for (const dep of depends) {
      if (moduleConfigs[dep] && moduleConfigs[dep].enabled !== false) {
        edges.push([dep, id]);
      }
    }
  }

  return { nodes, edges };
}

function getLoadOrder(moduleConfigs) {
  const { nodes, edges } = buildDependencyGraph(moduleConfigs);
  return topologicalSort(nodes, edges);
}

function getUnloadOrder(moduleConfigs) {
  const loadOrder = getLoadOrder(moduleConfigs);
  return loadOrder.slice().reverse();
}

function getIndependentModules(moduleConfigs, loadedModules) {
  const { nodes, edges } = buildDependencyGraph(moduleConfigs);
  const loaded = new Set(loadedModules);
  const independent = [];

  for (const node of nodes) {
    if (!loaded.has(node)) {
      const hasLoadedDeps = edges.some(([from, to]) => to === node && loaded.has(from));
      if (!hasLoadedDeps) {
        independent.push(node);
      }
    }
  }

  return independent;
}

function validateDependencies(moduleConfigs) {
  const { nodes, edges } = buildDependencyGraph(moduleConfigs);
  try {
    topologicalSort(nodes, edges);
    return { valid: true };
  } catch (e) {
    return { valid: false, error: e.message };
  }
}

function getModuleInfo(moduleId, moduleConfigs) {
  const config = moduleConfigs[moduleId];
  if (!config) return null;

  return {
    id: moduleId,
    enabled: config.enabled !== false,
    depends: config.depends || [],
    dependents: Object.entries(moduleConfigs)
      .filter(([, c]) => (c.depends || []).includes(moduleId) && c.enabled !== false)
      .map(([id]) => id),
  };
}

module.exports = {
  topologicalSort,
  buildDependencyGraph,
  getLoadOrder,
  getUnloadOrder,
  getIndependentModules,
  validateDependencies,
  getModuleInfo,
};
