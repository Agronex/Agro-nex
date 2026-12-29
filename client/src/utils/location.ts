let pending: Promise<{ lat: number; lon: number }> | undefined;

export function getUserLocation(): Promise<{ lat: number; lon: number }> {
  if (pending) return pending;
  pending = new Promise<{ lat: number; lon: number }>((resolve, reject) => {
    if (!navigator.geolocation) {
      return reject(new Error("Geolocation is not supported by your browser"));
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
        });
      },
      (err) => {
        reject(new Error("Failed to fetch location: " + err.message));
      },
      { timeout: 5000, maximumAge: 60000 }
    );
  }).finally(() => { pending = undefined; });
  return pending;
}

