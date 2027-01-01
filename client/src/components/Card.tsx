import React from 'react';

interface CardProps {
  children: React.ReactNode;
  className?: string;
  header?: React.ReactNode;
  footer?: React.ReactNode;
}

export default function Card({ children, className = '', header, footer }: CardProps) {
  return (
    <div className={`surface ${className}`}>
      {header && <div className="surface-title">{header}</div>}
      <div className="surface-body">{children}</div>
      {footer && <div className="border-t border-gray-200 p-4 md:p-6">{footer}</div>}
    </div>
  );
}
