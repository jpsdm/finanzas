'use client';

import { useState } from 'react';
import { Landmark, Link as LinkIcon } from 'lucide-react';

export type LogoProps = {
  logo?: string | null;
  color: string;
  initials?: string | null;
  connected?: boolean;
  square?: boolean;
  size?: number;
  title?: string;
};

export function BankLogo(props: LogoProps) {
  // outro logo recomeça sem o erro do anterior
  return <Logo key={props.logo ?? ''} {...props} />;
}

function Logo({ logo, color, initials, connected, square, size = 34, title }: LogoProps) {
  const [broken, setBroken] = useState(false);
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }} title={title}>
      <span
        className={`flex size-full items-center justify-center overflow-hidden font-bold lowercase text-white ${square ? 'rounded-lg' : 'rounded-full'}`}
        style={{ background: color, fontSize: size * 0.4 }}
      >
        {logo && !broken ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={logo}
            alt=""
            className="size-full object-cover"
            onError={() => setBroken(true)}
            // a imagem pode falhar antes de o React ligar o onError
            ref={(img) => {
              if (img?.complete && !img.naturalWidth) setBroken(true);
            }}
          />
        ) : (
          initials || <Landmark size={size * 0.5} />
        )}
      </span>
      {connected && (
        <span className="absolute -right-1 bottom-0 flex size-[42%] items-center justify-center rounded-full bg-accent text-white ring-2 ring-panel">
          <LinkIcon size={size * 0.24} strokeWidth={3} />
        </span>
      )}
    </span>
  );
}
