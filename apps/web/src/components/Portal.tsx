import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** Pencereler body'ye taşınır: kart içinde açılsa da sayfanın üstünde, ekranın tamamında görünür. */
export const Portal = ({ children }: { children: ReactNode }) => createPortal(children, document.body);
