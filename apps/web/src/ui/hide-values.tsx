'use client';

import { useEffect, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

export function HideValues() {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    try {
      setHidden(localStorage.getItem('hide') === '1');
    } catch {}
  }, []);
  const toggle = () => {
    setHidden(!hidden);
    document.documentElement.classList.toggle('hide-values', !hidden);
    try {
      localStorage.setItem('hide', hidden ? '0' : '1');
    } catch {}
  };
  return (
    <button type="button" onClick={toggle} aria-pressed={hidden} aria-label={hidden ? 'Mostrar valores' : 'Ocultar valores'} className="btn-icon !size-12">
      {hidden ? <EyeOff size={19} /> : <Eye size={19} />}
    </button>
  );
}
