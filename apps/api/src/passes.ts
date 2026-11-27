import { existsSync } from 'node:fs';
import { config } from './config.js';

export function walletAvailability() {
  const appleReady = Boolean(
    config.apple.passTypeId &&
      config.apple.teamId &&
      config.apple.certPath &&
      config.apple.keyPath &&
      config.apple.wwdrPath &&
      existsSync(config.apple.certPath) &&
      existsSync(config.apple.keyPath) &&
      existsSync(config.apple.wwdrPath),
  );
  const googleReady = Boolean(
    config.googleWallet.issuerId &&
      config.googleWallet.serviceAccountPath &&
      existsSync(config.googleWallet.serviceAccountPath),
  );
  return {
    apple: appleReady ? 'configured' : 'not_configured',
    google: googleReady ? 'configured' : 'not_configured',
    appleMissing: appleReady
      ? []
      : ['APPLE_PASS_TYPE_ID', 'APPLE_TEAM_ID', 'APPLE_PASS_CERT_PATH', 'APPLE_PASS_KEY_PATH', 'APPLE_WWDR_CERT_PATH'].filter((key) => {
          const value = {
            APPLE_PASS_TYPE_ID: config.apple.passTypeId,
            APPLE_TEAM_ID: config.apple.teamId,
            APPLE_PASS_CERT_PATH: config.apple.certPath,
            APPLE_PASS_KEY_PATH: config.apple.keyPath,
            APPLE_WWDR_CERT_PATH: config.apple.wwdrPath,
          }[key];
          return !value || (key.endsWith('_PATH') && !existsSync(String(value)));
        }),
    googleMissing: googleReady ? [] : ['GOOGLE_WALLET_ISSUER_ID', 'GOOGLE_WALLET_SERVICE_ACCOUNT_PATH'],
  };
}

export type PassPreview = {
  businessName: string;
  customerName: string;
  token: string;
  balanceLabel: string;
  balanceValue: string;
  rewardName: string | null;
  locations: Array<{ latitude: number; longitude: number; name: string }>;
  accent: string;
};

/** Unsigned pass.json content. Signing is refused until certificates exist. */
export function buildApplePassJson(pass: PassPreview) {
  return {
    formatVersion: 1,
    passTypeIdentifier: config.apple.passTypeId || 'pass.not.configured',
    serialNumber: pass.token.slice(0, 32),
    teamIdentifier: config.apple.teamId || 'UNSET',
    organizationName: pass.businessName,
    description: `${pass.businessName} loyalty card`,
    logoText: pass.businessName,
    foregroundColor: 'rgb(255, 248, 244)',
    backgroundColor: 'rgb(42, 28, 20)',
    storeCard: {
      primaryFields: [{ key: 'balance', label: pass.balanceLabel, value: pass.balanceValue }],
      secondaryFields: [{ key: 'member', label: 'Member', value: pass.customerName }],
      auxiliaryFields: pass.rewardName ? [{ key: 'reward', label: 'Reward', value: pass.rewardName }] : [],
    },
    barcodes: [{ format: 'PKBarcodeFormatQR', message: pass.token, messageEncoding: 'iso-8859-1' }],
    locations: pass.locations.map((location) => ({
      latitude: location.latitude,
      longitude: location.longitude,
      relevantText: location.name,
    })),
  };
}

export function buildGoogleLoyaltyObject(pass: PassPreview) {
  return {
    id: `${config.googleWallet.issuerId || 'issuer'}.${pass.token.slice(0, 32)}`,
    classId: `${config.googleWallet.issuerId || 'issuer'}.${pass.businessName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'loyalty'}`,
    state: 'ACTIVE',
    accountId: pass.token,
    accountName: pass.customerName,
    loyaltyPoints: { label: pass.balanceLabel, balance: { string: pass.balanceValue } },
    barcode: { type: 'QR_CODE', value: pass.token },
  };
}
