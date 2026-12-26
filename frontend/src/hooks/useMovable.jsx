import { useCallback, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * One mount of a node that can be shown in one place or another without remounting, so what it holds (a live stream and
 * the rows it has received) survives the move. The node is rendered into an element of its own, and that element is
 * what moves.
 *
 * @param {import('react').ReactNode} node what to mount, or null for nothing
 * @returns {{mount: import('react').ReactNode, slot: import('react').ReactNode}} {@code mount} is rendered once, somewhere
 *   that stays; {@code slot} wherever the node should be seen (null when there is nothing to show)
 */
export default function useMovable(node) {
  const [host] = useState(() => {
    const element = document.createElement('div');
    element.className = 'contents';
    return element;
  });
  const attach = useCallback((place) => { place?.appendChild(host); }, [host]);
  return {
    mount: node ? createPortal(node, host) : null,
    slot: node ? <div className="contents" ref={attach} /> : null,
  };
}
