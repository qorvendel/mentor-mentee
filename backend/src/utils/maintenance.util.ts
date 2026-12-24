/**
 * ============================================================================
 * MAINTENANCE MODE — KSRCE DIGITAL MENTOR–MENTEE SYSTEM
 * ============================================================================
 *
 * Genuine, server-enforced maintenance mode backed by the existing
 * `SystemSetting` JSON store (the same single source of truth used by the
 * Saturday meeting settings and the 5-Domain Mentoring switch). Nothing is
 * stored in browser localStorage or React state: the backend is authoritative
 * and the setting survives browser refresh, frontend rebuilds and server
 * restarts.
 *
 * Safe defaults: when no setting exists, maintenance is OFF so a fresh or
 * repaired store never locks anyone out.
 */

import { SystemSetting } from '../models/index.js';

export const MAINTENANCE_MODE_SETTING_KEY = 'maintenance_mode_enabled';
export const MAINTENANCE_TITLE_KEY = 'maintenance_title';
export const MAINTENANCE_MESSAGE_KEY = 'maintenance_message';
export const MAINTENANCE_ETA_KEY = 'maintenance_eta';
export const MAINTENANCE_CONTACT_KEY = 'maintenance_contact';

export const MAINTENANCE_DEFAULT_TITLE = "We're Under Maintenance";
export const MAINTENANCE_DEFAULT_MESSAGE =
  "The KSRCE Digital Mentor–Mentee Management System is temporarily offline for scheduled maintenance. " +
  'It will be available again once maintenance is complete.';
export const MAINTENANCE_DEFAULT_ETA: string | null = null;
export const MAINTENANCE_DEFAULT_CONTACT: string | null = null;

export interface MaintenanceConfig {
  enabled: boolean;
  title: string;
  message: string;
  eta: string | null;
  contact: string | null;
  updatedAt: string | null;
}

/**
 * Read the maintenance configuration from the JSON-backed SystemSetting store.
 * Missing or unreadable settings fail closed to safe defaults (maintenance OFF)
 * so an administrator can always reach the settings page and repair the state.
 */
export async function getMaintenanceConfig(): Promise<MaintenanceConfig> {
  try {
    const [
      modeRow,
      titleRow,
      messageRow,
      etaRow,
      contactRow,
    ] = await Promise.all(
      [
        MAINTENANCE_MODE_SETTING_KEY,
        MAINTENANCE_TITLE_KEY,
        MAINTENANCE_MESSAGE_KEY,
        MAINTENANCE_ETA_KEY,
        MAINTENANCE_CONTACT_KEY,
      ].map((key) => SystemSetting.findOne({ key }))
    );

    const enabled = String(modeRow?.value).toUpperCase() === 'ENABLED';

    return {
      enabled,
      title: titleRow?.value?.trim() || MAINTENANCE_DEFAULT_TITLE,
      message: messageRow?.value?.trim() || MAINTENANCE_DEFAULT_MESSAGE,
      eta: etaRow?.value?.trim() || MAINTENANCE_DEFAULT_ETA,
      contact: contactRow?.value?.trim() || MAINTENANCE_DEFAULT_CONTACT,
      updatedAt: modeRow?.updatedAt ? new Date(modeRow.updatedAt).toISOString() : null,
    };
  } catch {
    // Fail closed to OFF: an unreadable setting must never silently keep the
    // system in maintenance, and it must never expose raw errors.
    return {
      enabled: false,
      title: MAINTENANCE_DEFAULT_TITLE,
      message: MAINTENANCE_DEFAULT_MESSAGE,
      eta: MAINTENANCE_DEFAULT_ETA,
      contact: MAINTENANCE_DEFAULT_CONTACT,
      updatedAt: null,
    };
  }
}

/**
 * Convenience predicate: true only when maintenance is explicitly enabled.
 */
export async function isMaintenanceEnabled(): Promise<boolean> {
  return (await getMaintenanceConfig()).enabled;
}
