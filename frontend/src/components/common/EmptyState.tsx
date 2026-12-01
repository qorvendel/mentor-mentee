import React from 'react';

interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
  compact?: boolean;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  action,
  compact = false,
}) => {
  return (
    <div
      className={`empty-state ${compact ? 'is-compact' : ''}`.trim()}
      role="status"
    >
      {icon && (
        <div className="empty-state__icon" aria-hidden="true">
          {icon}
        </div>
      )}
      <h4>{title}</h4>
      <p>{description}</p>
      {action && <div className="empty-state__action">{action}</div>}
    </div>
  );
};
