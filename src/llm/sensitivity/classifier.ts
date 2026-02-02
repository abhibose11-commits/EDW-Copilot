import { DataSensitivity, LLMProvider } from '../types';
import { SensitivityDetector } from './detector';
import { logger } from '../../utils/logger';
import { configManager } from '../../utils/config';

export interface ClassificationResult {
  sensitivity: DataSensitivity;
  allowedProviders: LLMProvider[];
  reason: string;
  autoDetected: boolean;
}

export class SensitivityClassifier {
  private detector: SensitivityDetector;

  constructor() {
    this.detector = new SensitivityDetector();
  }

  classify(sql: string, override?: DataSensitivity): ClassificationResult {
    const config = configManager.getAnalysisConfig();

    // Use override if provided
    if (override) {
      return {
        sensitivity: override,
        allowedProviders: this.getProvidersForSensitivity(override),
        reason: 'User specified sensitivity level',
        autoDetected: false,
      };
    }

    // Auto-detect if enabled
    if (config.autoDetectSensitivity) {
      const detection = this.detector.detect(sql);
      return {
        sensitivity: detection.sensitivity,
        allowedProviders: this.getProvidersForSensitivity(detection.sensitivity),
        reason: this.getDetectionReason(detection.sensitivity, detection.patterns.length),
        autoDetected: true,
      };
    }

    // Use default sensitivity
    const defaultSensitivity = config.defaultSensitivity;
    return {
      sensitivity: defaultSensitivity,
      allowedProviders: this.getProvidersForSensitivity(defaultSensitivity),
      reason: 'Using default sensitivity level',
      autoDetected: false,
    };
  }

  private getProvidersForSensitivity(sensitivity: DataSensitivity): LLMProvider[] {
    switch (sensitivity) {
      case 'public':
        return ['cortex', 'claude', 'ollama'];
      case 'internal':
        return ['cortex', 'ollama'];
      case 'confidential':
        return ['cortex', 'ollama'];
      case 'restricted':
        return ['ollama']; // Only local provider for restricted data
      default:
        return ['ollama'];
    }
  }

  private getDetectionReason(sensitivity: DataSensitivity, patternCount: number): string {
    switch (sensitivity) {
      case 'restricted':
        return `Detected ${patternCount} restricted data pattern(s) - data will only be processed locally`;
      case 'confidential':
        return `Detected ${patternCount} confidential data pattern(s) - external cloud APIs excluded`;
      case 'internal':
        return 'Internal identifiers detected';
      case 'public':
        return 'No sensitive data patterns detected';
      default:
        return 'Unknown classification';
    }
  }

  isProviderAllowed(provider: LLMProvider, sensitivity: DataSensitivity): boolean {
    const allowedProviders = this.getProvidersForSensitivity(sensitivity);
    return allowedProviders.includes(provider);
  }

  getProviderPriority(sensitivity: DataSensitivity): LLMProvider[] {
    // Returns providers in priority order for the given sensitivity
    switch (sensitivity) {
      case 'public':
        // Prefer Cortex (free), then Claude, then local
        return ['cortex', 'claude', 'ollama'];
      case 'internal':
        // Cortex is preferred for internal data
        return ['cortex', 'ollama'];
      case 'confidential':
        // Cortex first (Snowflake-native), then local
        return ['cortex', 'ollama'];
      case 'restricted':
        // Only local is allowed
        return ['ollama'];
      default:
        return ['ollama'];
    }
  }

  getDetector(): SensitivityDetector {
    return this.detector;
  }
}
