import { RevoGridComponent } from '../src/components/revoGrid/revo-grid';

describe('plugin lookup', () => {
  it('returns a promise for name, constructor and missing lookups', async () => {
    const grid = new RevoGridComponent();
    class Plugin {
      readonly name = 'Example';
    }
    const plugin = new Plugin();
    grid.pluginService.add(plugin);

    await expect(grid.getPlugin(Plugin)).resolves.toBe(plugin);
    await expect(grid.getPlugin('EXAMPLE')).resolves.toBe(plugin);
    await expect(grid.getPlugin('missing')).resolves.toBeUndefined();

    grid.pluginService.remove(plugin);
    await expect(grid.getPlugin(Plugin)).resolves.toBeUndefined();
    await expect(grid.getPlugin('example')).resolves.toBeUndefined();
  });
});
