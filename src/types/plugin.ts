/**
 * Interface for plugin components
 */
export interface PluginBaseComponent {
    /** Stable, optional identifier; names must be unique ignoring case. */
    readonly name?: string;
    /**
     * Cleans up plugin's resources
     */
    destroy?(): void;
}
