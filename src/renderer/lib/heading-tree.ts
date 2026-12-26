import type { HeadingNode } from './markdown';

export function applyCollapsedState(nodes: HeadingNode[], collapsedIds: Set<string>): HeadingNode[] {
  return nodes.map((node) => ({
    ...node,
    collapsed: collapsedIds.has(node.id),
    children: applyCollapsedState(node.children, collapsedIds),
  }));
}

export function collectCollapsibleHeadingIds(nodes: HeadingNode[], ids: Set<string>): void {
  nodes.forEach((node) => {
    if (node.children.length > 0) {
      ids.add(node.id);
    }
    collectCollapsibleHeadingIds(node.children, ids);
  });
}

export function flattenHeadingIds(nodes: HeadingNode[]): Set<string> {
  const ids = new Set<string>();
  nodes.forEach((node) => {
    ids.add(node.id);
    flattenHeadingIds(node.children).forEach((id) => ids.add(id));
  });
  return ids;
}

export function nestHeadingNodes(nodes: HeadingNode[]): HeadingNode[] {
  const roots: HeadingNode[] = [];
  const stack: HeadingNode[] = [];

  nodes.forEach((node) => {
    const nextNode = { ...node, children: [] };
    while (stack.length > 0 && stack[stack.length - 1].level >= nextNode.level) {
      stack.pop();
    }
    const parent = stack[stack.length - 1];
    if (parent) {
      parent.children.push(nextNode);
    } else {
      roots.push(nextNode);
    }
    stack.push(nextNode);
  });

  return roots;
}
