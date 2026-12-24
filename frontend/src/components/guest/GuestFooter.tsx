import React from 'react';
import { Landmark, Layers } from 'lucide-react';

export const GuestFooter: React.FC = () => {
  return (
    <footer className="gp-footer">
      <div className="gp-footer-inner">
        <span className="gp-footer-side">
          <Landmark size={15} aria-hidden="true" />
          <span>K.S.R. College of Engineering (Autonomous), Tiruchengode – 637 215, Namakkal (Dt).</span>
        </span>
        <span className="gp-footer-side">
          <Layers size={15} aria-hidden="true" />
          <span>Digital Mentor–Mentee Management System v1.0</span>
        </span>
      </div>
    </footer>
  );
};
