/**
 * Interface for plugin components
 */
export interface PluginBaseComponent {
    /** Stable, optional identifier used to look up an active plugin. */
    readonly name?: string;
    /**
     * Cleans up plugin's resources
     */
    destroy?(): void;
}
