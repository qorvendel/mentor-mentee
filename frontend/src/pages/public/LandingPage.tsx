import React from 'react';
import { LoginPage } from '../auth/LoginPage';

/**
 * Public landing route (`/`): renders the unified full-screen 70:30 split-screen
 * institutional landing and portal sign-in experience directly so `/` and
 * `/login` present one consistent KSRCE entry point without a separate layout.
 */
export const LandingPage: React.FC = () => {
  return <LoginPage />;
};
