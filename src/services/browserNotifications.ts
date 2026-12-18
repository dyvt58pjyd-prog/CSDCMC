export type BrowserNotificationState = 'unsupported' | 'default' | 'granted' | 'denied';

export function getBrowserNotificationState(): BrowserNotificationState {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return window.Notification.permission as BrowserNotificationState;
}

export async function requestBrowserNotificationPermission(): Promise<BrowserNotificationState> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const current = window.Notification.permission;
    if (current === 'granted' || current === 'denied') {
      return current;
    }
    const result = await window.Notification.requestPermission();
    return result as BrowserNotificationState;
  } catch {
    // Older browsers use the callback form.
    return await new Promise<BrowserNotificationState>((resolve) => {
      try {
        window.Notification.requestPermission((result) => {
          resolve(result as BrowserNotificationState);
        });
      } catch {
        resolve('unsupported');
      }
    });
  }
}

export function showBrowserNotification(
  title: string,
  options: { body?: string; tag?: string } = {},
): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (window.Notification.permission !== 'granted') return;

  const payload: NotificationOptions = {
    body: options.body ?? '',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: options.tag ?? 'csdcmc-live',
  };

  try {
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker
        .getRegistration()
        .then((registration) => {
          if (registration) {
            return registration.showNotification(title, payload);
          }
          const fallback = new window.Notification(title, payload);
          fallback.onclick = () => {
            window.focus();
            fallback.close();
          };
          return undefined;
        })
        .catch(() => {
          try {
            const fallback = new window.Notification(title, payload);
            fallback.onclick = () => {
              window.focus();
              fallback.close();
            };
          } catch {
            // Ignore notification errors; in-app banner and sound still work.
          }
        });
      return;
    }
    const notification = new window.Notification(title, payload);
    notification.onclick = () => {
      window.focus();
      notification.close();
    };
  } catch {
    // Ignore notification errors; in-app banner and sound still work.
  }
}
