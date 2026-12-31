/**
 * Ref-counted root scroll lock (locks both `<html>` and `<body>`) so overlapping
 * modals/bottom sheets prevent background scrolling AND can never get stuck locked.
 */
let lockCount = 0;

export function lockBodyScroll(): () => void {
  if (typeof document === 'undefined') return () => {};
  lockCount += 1;
  if (lockCount === 1) {
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    lockCount = Math.max(0, lockCount - 1);
    if (lockCount === 0) {
      document.documentElement.style.overflow = '';
      document.body.style.overflow = '';
    }
  };
}
