'use client';

import { useLayoutEffect, useRef, type TextareaHTMLAttributes } from 'react';

/**
 * A textarea that grows with its content, so long blueprint fields are shown in
 * full while editing instead of hiding behind an inner scrollbar.
 */
export function AutoTextarea({ value, onChange, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const ref = useRef<HTMLTextAreaElement>(null);

  const resize = () => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  };

  useLayoutEffect(() => {
    resize();
  }, [value]);

  return (
    <textarea
      ref={ref}
      {...rest}
      value={value}
      onChange={(event) => {
        resize();
        onChange?.(event);
      }}
    />
  );
}
