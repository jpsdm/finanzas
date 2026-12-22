'use client';

import { useState, type ClipboardEvent, type ComponentProps, type FormEvent } from 'react';
import { formatAmount, maskAmount, parsePasted } from '@finanzas/core/domain/money';

type Props = Omit<ComponentProps<'input'>, 'onChange' | 'type' | 'inputMode'> & {
  onValueChange?: (value: string) => void;
};

/** Campo de dinheiro: digitando, os números entram pelos centavos; colando, vale o valor copiado. */
export function MoneyInput({ defaultValue, onValueChange, ...props }: Props) {
  const [initial] = useState(() => {
    const cents = parsePasted(String(defaultValue ?? ''));
    return cents === null ? '' : formatAmount(cents);
  });
  const set = (input: HTMLInputElement, value: string) => {
    input.value = value;
    onValueChange?.(value);
  };
  const type = (event: FormEvent<HTMLInputElement>) => {
    const deleting = (event.nativeEvent as InputEvent).inputType?.startsWith('delete') ?? false;
    set(event.currentTarget, maskAmount(event.currentTarget.value, deleting));
  };
  const paste = (event: ClipboardEvent<HTMLInputElement>) => {
    event.preventDefault();
    const cents = parsePasted(event.clipboardData.getData('text'));
    // texto que não é um valor não apaga o que já está no campo
    if (cents !== null) set(event.currentTarget, formatAmount(cents));
  };
  return (
    <input
      placeholder="0,00"
      autoComplete="off"
      {...props}
      inputMode="decimal"
      // controlado por quem usa, ou livre (o reset do formulário continua funcionando)
      {...(props.value === undefined ? { defaultValue: initial } : {})}
      onChange={type}
      onPaste={paste}
    />
  );
}
