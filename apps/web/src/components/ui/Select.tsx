/**
 * Tasarıma uygun açılır seçim. Yerel <select> listesi işletim sistemi görünümünde açıldığı için
 * liste burada çizilir. API yerel select ile aynı: <option>/<optgroup> çocukları, value, onChange(e.target.value).
 */
import { Check, ChevronDown } from 'lucide-react';
import {
  Children, isValidElement, useCallback, useEffect, useId, useLayoutEffect, useRef, useState,
  type ChangeEvent, type KeyboardEvent, type ReactElement, type ReactNode, type SelectHTMLAttributes,
} from 'react';
import { Portal } from '../Portal';

type Opt = { value: string; label: string; disabled: boolean; group?: string };

const text = (n: ReactNode): string =>
  n == null || typeof n === 'boolean' ? '' : typeof n === 'string' || typeof n === 'number' ? String(n) : Array.isArray(n) ? n.map(text).join('') : isValidElement(n) ? text((n.props as { children?: ReactNode }).children) : '';

function collect(children: ReactNode, group?: string, out: Opt[] = []): Opt[] {
  Children.forEach(children, (c) => {
    if (!isValidElement(c)) return;
    const el = c as ReactElement<{ value?: string | number; label?: string; disabled?: boolean; children?: ReactNode }>;
    if (el.type === 'option') {
      const label = text(el.props.children);
      out.push({ value: String(el.props.value ?? label), label, disabled: !!el.props.disabled, group });
    } else if (el.type === 'optgroup') collect(el.props.children, el.props.label, out);
    else collect(el.props.children, group, out);
  });
  return out;
}

export function Select({ children, value, defaultValue, onChange, disabled, id, name, className, style, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  const opts = collect(children);
  const [inner, setInner] = useState(String(defaultValue ?? opts[0]?.value ?? ''));
  const cur = value !== undefined ? String(value) : inner;
  const sel = opts.find((o) => o.value === cur) ?? (value === undefined ? undefined : opts.find((o) => o.value === ''));
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [pos, setPos] = useState<{ left: number; width: number; top?: number; bottom?: number; maxH: number }>();
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const listId = useId();
  const typed = useRef({ s: '', t: 0 });

  const place = useCallback(() => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const below = innerHeight - r.bottom - 8, above = r.top - 8;
    const up = below < 240 && above > below;
    const width = Math.min(Math.max(r.width, 200), innerWidth - 16);
    setPos({ left: Math.max(8, Math.min(r.left, innerWidth - width - 8)), width, maxH: Math.min(320, (up ? above : below) - 4), ...(up ? { bottom: innerHeight - r.top + 4 } : { top: r.bottom + 4 }) });
  }, []);

  useLayoutEffect(() => { if (open) place(); }, [open, place]);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { const t = e.target as Node; if (!btn.current?.contains(t) && !list.current?.contains(t)) setOpen(false); };
    const move = (e: Event) => { if (!list.current?.contains(e.target as Node)) place(); };
    addEventListener('pointerdown', down, true);
    addEventListener('scroll', move, true);
    addEventListener('resize', place);
    return () => { removeEventListener('pointerdown', down, true); removeEventListener('scroll', move, true); removeEventListener('resize', place); };
  }, [open, place]);
  useEffect(() => {
    if (open && active >= 0) list.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const choose = (o: Opt) => {
    if (o.disabled) return;
    setOpen(false);
    btn.current?.focus();
    if (o.value === cur) return;
    if (value === undefined) setInner(o.value);
    const target = { value: o.value, name: name ?? '', id: id ?? '' };
    onChange?.({ target, currentTarget: target } as unknown as ChangeEvent<HTMLSelectElement>);
  };
  const step = (from: number, d: number) => {
    for (let i = from + d; i >= 0 && i < opts.length; i += d) if (!opts[i].disabled) return i;
    return from;
  };
  const show = () => { setActive(Math.max(0, opts.findIndex((o) => o.value === cur))); setOpen(true); };

  const onKey = (e: KeyboardEvent) => {
    const k = e.key;
    if (k === 'ArrowDown' || k === 'ArrowUp') {
      e.preventDefault();
      if (!open) return show();
      setActive((a) => step(a, k === 'ArrowDown' ? 1 : -1));
    } else if (k === 'Home' || k === 'End') {
      if (!open) return;
      e.preventDefault();
      setActive(k === 'Home' ? step(-1, 1) : step(opts.length, -1));
    } else if (k === 'Enter' || k === ' ') {
      e.preventDefault();
      if (!open) show();
      else if (opts[active]) choose(opts[active]);
    } else if (k === 'Escape' && open) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    } else if (k === 'Tab') setOpen(false);
    else if (k.length === 1) {
      const now = Date.now();
      typed.current = { s: (now - typed.current.t < 600 ? typed.current.s : '') + k.toLocaleLowerCase('tr'), t: now };
      const i = opts.findIndex((o) => !o.disabled && o.label.toLocaleLowerCase('tr').startsWith(typed.current.s));
      if (i >= 0) (open ? setActive(i) : choose(opts[i]));
    }
  };

  let lastGroup: string | undefined;
  return (
    <span className={`ui-control ui-select ${className ?? ''}`} style={style}>
      <button
        ref={btn}
        type="button"
        id={id}
        disabled={disabled}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
        aria-label={rest['aria-label']}
        aria-labelledby={rest['aria-labelledby']}
        title={rest.title}
        className={sel && sel.value !== '' ? '' : 'placeholder'}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKey}
      >
        <span>{sel?.label ?? ''}</span>
      </button>
      <ChevronDown size={16} strokeWidth={1.25} aria-hidden="true" />
      {open && pos && (
        <Portal>
          <div ref={list} id={listId} role="listbox" className="ui-select-list" style={{ left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom, maxHeight: pos.maxH }}>
            {opts.map((o, i) => {
              const head = o.group !== lastGroup && o.group ? o.group : null;
              lastGroup = o.group;
              return (
                <div key={i} role="presentation">
                  {head && <div className="ui-select-group" role="presentation">{head}</div>}
                  <div
                    id={`${listId}-${i}`}
                    data-i={i}
                    role="option"
                    aria-selected={o.value === cur}
                    aria-disabled={o.disabled || undefined}
                    className={`ui-select-opt ${o.group ? 'in-group' : ''} ${i === active ? 'active' : ''}`}
                    onPointerEnter={() => !o.disabled && setActive(i)}
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => choose(o)}
                  >
                    <span>{o.label}</span>
                    {o.value === cur && <Check size={16} strokeWidth={1.25} aria-hidden="true" />}
                  </div>
                </div>
              );
            })}
          </div>
        </Portal>
      )}
    </span>
  );
}
