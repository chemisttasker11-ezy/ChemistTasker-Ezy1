import { useEffect, useRef, useState } from 'react';

export default function useConnection() {
  const [online, setOnline] = useState(() => navigator.onLine !== false);
  const connected = useRef(online);
  useEffect(() => {
    const update = () => { connected.current = navigator.onLine !== false; setOnline(connected.current); };
    window.addEventListener('online', update); window.addEventListener('offline', update);
    update();
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);
  return { online, connected };
}
