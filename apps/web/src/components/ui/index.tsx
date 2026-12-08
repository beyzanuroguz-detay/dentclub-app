/** Ortak form bileşenleri: uygulamadaki her seçim, tarih, saat ve arama kutusu buradan geçer. */
import { Calendar, ChevronDown, Clock, Search } from 'lucide-react';
import type { InputHTMLAttributes, SelectHTMLAttributes } from 'react';
import './forms.css';

const icon = { size: 16, strokeWidth: 1.25, 'aria-hidden': true } as const;

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className="ui-control">
      <select {...props} />
      <ChevronDown {...icon} />
    </span>
  );
}

export function DateInput(props: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  return (
    <span className="ui-control">
      <input {...props} type="date" />
      <Calendar {...icon} />
    </span>
  );
}

export function TimeInput(props: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  return (
    <span className="ui-control">
      <input {...props} type="time" />
      <Clock {...icon} />
    </span>
  );
}

export function SearchInput(props: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  return (
    <span className="ui-control search">
      <input {...props} type="search" />
      <Search {...icon} />
    </span>
  );
}
