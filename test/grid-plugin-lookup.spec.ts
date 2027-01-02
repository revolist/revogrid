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

describe('function plugin lookup through the grid', () => {
  it('creates definitions from the plugins prop and resolves their API', async () => {
    const grid = new RevoGridComponent();
    const element = document.createElement('div') as unknown as HTMLRevoGridElement;
    Object.defineProperty(grid, 'element', { value: element });
    const providers = { plugins: grid.pluginService } as any;
    grid.getPluginData = () => providers;

    const { definePlugin } = await import('../src/plugins/define.plugin');
    const Providers = definePlugin(({ providers }) => ({ providers }), {
      name: 'providers',
    });
    class ClassPlugin {
      constructor(readonly revogrid: HTMLRevoGridElement) {}
    }

    grid.pluginsChanged([Providers, ClassPlugin as any]);
    const api = await grid.getPlugin(Providers);
    expect(api?.providers).toBe(providers);
    await expect(grid.getPlugin(ClassPlugin)).resolves.toBeInstanceOf(ClassPlugin);
    await expect(grid.getPlugin('providers')).resolves.toBe(
      grid.pluginService.getByClass(Providers),
    );
    await expect(grid.getPlugins()).resolves.toHaveLength(2);

    grid.pluginsChanged([ClassPlugin as any], [Providers, ClassPlugin as any]);
    await expect(grid.getPlugin(Providers)).resolves.toBeUndefined();
    await expect(grid.getPlugins()).resolves.toHaveLength(1);
  });
});
