// Keep article details outside the journal loading boundary: sending that
// streamed fallback before the lookup settles would commit HTTP 200 for a
// confirmed missing story. Both groups still use the same editorial shell.
export { default } from '@/app/(hub)/layout';
