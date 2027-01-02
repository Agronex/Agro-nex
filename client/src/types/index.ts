export interface WeatherData {
  fallbackLocation?: string;
  temperature: number;
  humidity: number;
  rainfall: number;
  windSpeed: number;
  uvIndex: number;
  condition: string;
  forecast: WeatherForecast[];
}

export interface WeatherForecast {
  date: string;
  temperature: {
    max: number;
    min: number;
  };
  condition: string;
  rainfall: number;
}

export interface CropPrice {
  id: string;
  name: string;
  currentPrice: number;
  arrivalDate?: string;
  minPrice: number;
  modalPrice: number;
  maxPrice: number;
  unit: string;
  market: string;
}

export interface CropRecord {
  id: string;
  cropName: string;
  variety: string;
  plantingDate: string;
  expectedHarvest: string;
  area: number;
  location: string;
  status: 'planted' | 'growing' | 'harvested';
  notes: string;
}

export interface DiseaseDetection {
  suggestions: any;
  plantName: any;
  similarImage: any;
  id: string;
  imageName: string;
  detectedDisease: string;
  confidence: number;
  severity: 'low' | 'medium' | 'high';
  treatment: string;
  preventiveMeasures: string[];
  date: string;
}

export interface Alert {
  id: string;
  type: 'weather' | 'pest' | 'disease' | 'irrigation';
  severity: 'info' | 'warning' | 'critical';
  title: string;
  message: string;
  timestamp: string;
  read: boolean;
}

export type YieldMode = 'pre_sowing' | 'in_season';

export interface YieldRequest {
  mode: YieldMode;
  crop: string;
  season: string;
  year: number;
  state: string;
  district?: string;
  latitude?: number;
  longitude?: number;
  area_ha?: number;
}

export interface YieldOptions {
  schema_version: string;
  crops: string[];
  seasons: string[];
  crop_seasons: Record<string, string[]>;
  states: string[];
  districts: Record<string, string[]>;
  min_year: number;
  max_year: number;
  harvest_duration_days: Record<string, [number, number]>;
  harvest_duration_note: string | null;
  stress_rule_flags: string[];
  stress_rule_note: string | null;
  caveat: string | null;
}

export interface YieldStressAssessment {
  window_prefix: string;
  window: string;
  window_days: number;
  flags: Record<string, boolean>;
  active_flags: string[];
  note: string;
}

export interface YieldResult {
  schema_version: string;
  model: {
    package_version: string | null;
    mode: YieldMode;
    model_name: string | null;
    model_file: string | null;
    selection_metric: string | null;
    validation_rmse_log: number | null;
    training_label_years: string | null;
    history_label_years: string | null;
  };
  resolved_request: {
    mode: YieldMode;
    crop: string;
    season: string;
    year: number;
    state: string;
    district: string;
  };
  prediction: {
    unit: string;
    yield_q_ha: number;
    interval_90_q_ha: [number, number];
    historical_baseline_q_ha: number;
    vs_historical_baseline_pct: number | null;
    low_yield_definition: string;
    low_yield_threshold_q_ha: number;
    low_yield_risk: number | null;
    low_yield_risk_note: string;
    harvest: {
      area_ha: number;
      total_harvest_tonnes: number;
      total_harvest_interval_90_tonnes: [number, number];
    } | null;
    /** Always null: the browser never supplies a price, so revenue is never computed. */
    gross_revenue: null;
    rule_based_stress: YieldStressAssessment;
    indicative_harvest_window: {
      earliest: string;
      latest: string;
      basis: string;
      learned_from_labels: boolean;
    };
  };
  uncertainty: {
    level: number;
    method: string;
    q_log: number;
    n_calibration_residuals: number;
    calibration_source: string | null;
    note: string;
  };
  provenance: {
    location: {
      source: string;
      coordinate_source: string;
      coordinate_confidence: string;
      latitude: number;
      longitude: number;
      district: string;
      note: string;
    };
    weather: {
      source: string;
      requested_window: { start: string; end: string };
      variables: string[];
      note: string;
    };
    history: {
      source: string;
      time_aware_history_function: string;
      target_year_labels_excluded_before: number;
      latest_label_year_used: number | null;
      baseline_source_code: number | null;
    };
    warnings: string[];
  };
}

export type ChatRole = 'user' | 'assistant' | 'system';
export type ChatResponseLength = 'short' | 'balanced' | 'detailed';
export type ChatResponseTone = 'professional' | 'friendly' | 'coach';
export type WeatherUnit = 'metric' | 'imperial';
export type DensityMode = 'comfortable' | 'compact';
export type ThemeMode = 'light' | 'system' | 'dark';
export type DigestFrequency = 'never' | 'daily' | 'weekly';
export type DefaultView = 'dashboard' | 'weather' | 'disease-detection' | 'market-prices' | 'yield-prediction' | 'farm-logbook' | 'community' | 'settings';

export interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;
  timestamp: string;
}

export interface ChatThread {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  lastMessagePreview: string;
  messageCount: number;
}

export interface ChatSettings {
  streamingEnabled: boolean;
  memoryDepth: number;
  responseLength: ChatResponseLength;
  tone: ChatResponseTone;
  temperature: number;
  maxTokens: number;
  practicalBias: boolean;
}

export interface WeatherSettings {
  units: WeatherUnit;
  locationLabel: string;
  latitude: number | null;
  longitude: number | null;
  refreshMinutes: number;
}

export interface NotificationSettings {
  enabled: boolean;
  weatherAlerts: boolean;
  diseaseAlerts: boolean;
  marketAlerts: boolean;
  quietHoursEnabled: boolean;
  quietHoursStart: string;
  quietHoursEnd: string;
  digestFrequency: DigestFrequency;
  soundEnabled: boolean;
}

export interface AppearanceSettings {
  theme: ThemeMode;
  fontScale: number;
  density: DensityMode;
  highContrast: boolean;
  reducedMotion: boolean;
}

export interface PrivacySettings {
  saveChatHistory: boolean;
  allowAnalytics: boolean;
  shareUsageData: boolean;
  autoDeleteDays: number;
}

export interface SessionSettings {
  defaultView: DefaultView;
  rememberSidebarState: boolean;
}

export interface UserSettings {
  ai: ChatSettings;
  weather: WeatherSettings;
  notifications: NotificationSettings;
  appearance: AppearanceSettings;
  privacy: PrivacySettings;
  session: SessionSettings;
}

export const DEFAULT_USER_SETTINGS: UserSettings = {
  ai: {
    streamingEnabled: true,
    memoryDepth: 20,
    responseLength: 'balanced',
    tone: 'professional',
    temperature: 0.55,
    maxTokens: 700,
    practicalBias: true,
  },
  weather: {
    units: 'metric',
    locationLabel: '',
    latitude: null,
    longitude: null,
    refreshMinutes: 10,
  },
  notifications: {
    enabled: true,
    weatherAlerts: true,
    diseaseAlerts: true,
    marketAlerts: false,
    quietHoursEnabled: false,
    quietHoursStart: '22:00',
    quietHoursEnd: '06:00',
    digestFrequency: 'daily',
    soundEnabled: true,
  },
  appearance: {
    theme: 'light',
    fontScale: 100,
    density: 'comfortable',
    highContrast: false,
    reducedMotion: false,
  },
  privacy: {
    saveChatHistory: true,
    allowAnalytics: true,
    shareUsageData: false,
    autoDeleteDays: 0,
  },
  session: {
    defaultView: 'dashboard',
    rememberSidebarState: true,
  },
};

// src/types.ts
export interface CommunityPost {
  id: string; 
  author: string; // user displayName or email
  title: string;
  content: string;
  category: 'question' | 'tip' | 'success' | 'alert';
  timestamp: any; // Firestore timestamp (serverTimestamp) or ISO string
  likes: number;
  replies: number;
}
