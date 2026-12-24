import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';

interface GuestPageHeaderProps {
  title: string;
  currentLabel: string;
  intro: string;
}

export const GuestPageHeader: React.FC<GuestPageHeaderProps> = ({
  title,
  currentLabel,
  intro,
}) => {
  const navigate = useNavigate();

  return (
    <div className="gp-page-head">
      <nav className="gp-breadcrumb" aria-label="Breadcrumb">
        <button type="button" onClick={() => navigate('/guest/dashboard')}>
          Guest Dashboard
        </button>
        <ChevronRight size={14} aria-hidden="true" />
        <span>{currentLabel}</span>
      </nav>
      <h1 className="gp-page-title">{title}</h1>
      <p className="gp-page-intro">{intro}</p>
    </div>
  );
};
