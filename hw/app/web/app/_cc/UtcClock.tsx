'use client';
/** เวลา UTC ใน build-stamp · เริ่มจากเวลาเซิร์ฟเวอร์ แล้วเดินทุก 1 วินาที */
import { useEffect, useState } from 'react';

function fmt(d: Date): string {
  return `${d.toISOString().slice(0, 19).replace('T', ' ')} UTC`;
}

export default function UtcClock({ initial }: { initial: string }) {
  const [t, setT] = useState(() => fmt(new Date(initial)));
  useEffect(() => {
    setT(fmt(new Date()));
    const id = setInterval(() => setT(fmt(new Date())), 1000);
    return () => clearInterval(id);
  }, []);
  return <span data-utc={t}>{t}</span>;
}
