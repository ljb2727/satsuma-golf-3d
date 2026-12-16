import { initializeApp } from 'firebase/app';
import { getAnalytics, isSupported, logEvent, Analytics } from 'firebase/analytics';

const firebaseConfig = {
  apiKey: 'AIzaSyDooCKEi-YwUxIrg3sxyU4cnxQlAZAv4Ss',
  authDomain: 'satsuma-course.firebaseapp.com',
  projectId: 'satsuma-course',
  storageBucket: 'satsuma-course.firebasestorage.app',
  messagingSenderId: '282709984802',
  appId: '1:282709984802:web:88861d448b7abad8b82c7b',
  measurementId: 'G-T6L1FE6SFR',
};

export const app = initializeApp(firebaseConfig);

let analyticsInstance: Analytics | null = null;

isSupported()
  .then((supported) => {
    if (supported) {
      analyticsInstance = getAnalytics(app);
    }
  })
  .catch(() => {
    // Analytics unsupported or blocked in current browser context
  });

export function trackEvent(eventName: string, params?: Record<string, string | number | boolean>) {
  if (analyticsInstance) {
    logEvent(analyticsInstance, eventName, params);
  }
}
