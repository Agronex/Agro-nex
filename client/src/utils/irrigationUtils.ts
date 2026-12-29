import { WeatherData } from "../types";

export const getIrrigationAdvice = (weather: WeatherData | null): string => {
  if (!weather) return '';

  if (weather.fallbackLocation) return 'Check local conditions before changing irrigation';
  if (weather.rainfall > 5) return 'Rain is forecast. Check soil moisture before watering';
  if (weather.humidity > 80) return 'Check soil moisture before watering in high humidity';
  if (weather.temperature > 30) return 'If the soil is dry, water early in the morning';
  
  return 'Normal irrigation schedule recommended';
};

export const getRainDetails = (weather: WeatherData | null): string => {
  if (!weather) return '';

  if (weather.rainfall <= 1) return 'minimal expected rainfall';
  if (weather.rainfall <= 5) return 'slight rain expected';
  if (weather.rainfall <= 10) return 'moderate rain expected';
  return 'heavy rain expected';
};
