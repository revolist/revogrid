import { PluginService } from '../src/components/revoGrid/plugin.service';

describe('PluginService lookup', () => {
  it('tracks named plugins through removal and destruction', () => {
    const service = new PluginService();
    class Plugin { readonly name = 'example'; destroy = jest.fn(); }
    class Derived extends Plugin {}
    const first = new Derived();
    const second = new Plugin();
    service.add(first);
    service.add(second);
    expect(service.getByName('example')).toBe(first);
    expect(service.getByClass(Plugin)).toBe(first);
    service.remove(first);
    expect(first.destroy).toHaveBeenCalledTimes(1);
    expect(service.getByName('example')).toBe(second);
    service.destroy();
    expect(second.destroy).toHaveBeenCalledTimes(1);
    expect(service.getByName('example')).toBeUndefined();
  });
});
