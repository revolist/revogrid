/**
 * Interface for plugin components
 */
export interface PluginBaseComponent {
  /** Stable, optional identifier. Names must be unique ignoring case. */
  readonly name?: string;
  /**
   * Cleans up plugin's resources
   */
  destroy?(): void;
}
