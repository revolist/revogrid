import type { E2EPage } from '@stencil/playwright';
import type { ExportFilePlugin } from '../../src/plugins/export/export.plugin';

export async function getExportCsv(page: E2EPage): Promise<string | null> {
  return page.evaluate(async () => {
    const grid = document.querySelector<HTMLRevoGridElement>('revo-grid');
    if (!grid) {
      throw new Error('Grid element was not found');
    }
    const plugins = await grid.getPlugins();
    const exportPlugin = plugins.find(
      (plugin): plugin is ExportFilePlugin =>
        'exportString' in plugin && typeof plugin.exportString === 'function',
    );
    if (!exportPlugin) {
      return null;
    }
    return await exportPlugin.exportString({ filename: 'e2e-export' });
  });
}
