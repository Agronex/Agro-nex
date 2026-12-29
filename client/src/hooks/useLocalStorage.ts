import { useEffect, useState } from 'react';

export function useLocalStorage<T>(key: string, initialValue: T) {
  const [storedValue, setStoredValue] = useState<T>(() => {
    try {
      const item = window.localStorage.getItem(key);
      const value = item ? JSON.parse(item) : initialValue;
      return Array.isArray(initialValue) && !Array.isArray(value) ? initialValue : value;
    } catch {
      return initialValue;
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(key, JSON.stringify(storedValue));
    } catch { /* Firestore remains the source of truth. */ }
  }, [key, storedValue]);

  return [storedValue, setStoredValue] as const;
}
