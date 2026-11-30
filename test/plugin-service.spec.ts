import { PluginService } from '../src/components/revoGrid/plugin.service';

describe('PluginService lookup', () => {
  it('rejects duplicate names without registering or leaking the new plugin', () => {
    const service = new PluginService();
    class Plugin { readonly name: string = 'Example'; destroy = jest.fn(); }
    class Derived extends Plugin { readonly name: string = 'eXAMPLE'; }
    const first = new Plugin();
    const duplicate = new Derived();
    service.add(first);
    expect(() => service.add(duplicate)).toThrow('already registered');
    expect(duplicate.destroy).toHaveBeenCalledTimes(1);
    expect(first.destroy).not.toHaveBeenCalled();
    expect(service.get()).toEqual([first]);
    expect(service.getByName('EXAMPLE')).toBe(first);
    expect(service.getByClass(Plugin)).toBe(first);
    service.remove(first);
    expect(first.destroy).toHaveBeenCalledTimes(1);
    expect(service.getByName('example')).toBeUndefined();
    const replacement = new Derived();
    service.add(replacement);
    expect(service.getByName('example')).toBe(replacement);
    service.destroy();
    expect(replacement.destroy).toHaveBeenCalledTimes(1);
    expect(service.getByName('example')).toBeUndefined();
  });

  it('treats an empty string as a registered name throughout the lifecycle', () => {
    const service = new PluginService();
    const first = { name: '', destroy: jest.fn() };
    const duplicate = { name: '', destroy: jest.fn() };
    service.add(first);
    expect(service.getByName('')).toBe(first);
    expect(() => service.add(duplicate)).toThrow('already registered');
    expect(duplicate.destroy).toHaveBeenCalledTimes(1);
    expect(() => service.add(first)).toThrow('already registered');
    expect(first.destroy).not.toHaveBeenCalled();
    expect(service.get()).toEqual([first]);

    service.remove(first);
    expect(first.destroy).toHaveBeenCalledTimes(1);
    expect(service.getByName('')).toBeUndefined();

    const replacement = { name: '', destroy: jest.fn() };
    service.add(replacement);
    expect(service.getByName('')).toBe(replacement);
    service.destroy();
    expect(replacement.destroy).toHaveBeenCalledTimes(1);
    expect(service.getByName('')).toBeUndefined();
  });

  it('allows multiple unnamed plugins', () => {
    const service = new PluginService();
    const first = { destroy: jest.fn() };
    const second = { destroy: jest.fn() };
    service.add(first);
    service.add(second);
    expect(service.get()).toEqual([first, second]);
  });
});
