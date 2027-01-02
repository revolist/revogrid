import fs from 'fs/promises';
import path from 'path';
import chalk from 'chalk';

const mainRepoLink = 'https://github.com/revolist/revogrid';
const stencilJSLink = 'https://stenciljs.com';

async function generateReadme(files, output, variables, pkg) {
  try {
    // Read independently, then write once in the configured section order.
    const sections = await Promise.all(
      files.map(async (file) => {
        const filePath = path.join('readme', file);
        try {
          let content = await fs.readFile(filePath, 'utf-8');
          console.log(chalk.blue(`Processing ${file}...`));

          // Replace variables in the content
          content = content.replace(/\{\{(\w+)\}\}/g, (_, variable) => {
            return Object.hasOwn(variables, variable)
              ? variables[variable]
              : `{{${variable}}}`; // Replace or keep the placeholder if not found
          });

          return content + '\n\n';
        } catch (err) {
          if (err.code === 'ENOENT') {
            console.log(chalk.yellow(`Warning: ${file} not found, skipping.`));
            return '';
          } else {
            throw err;
          }
        }
      }),
    );
    await fs.writeFile(output, sections.join(''));

    console.log(
      chalk.green(`${pkg || 'JS'}: README.md successfully generated`),
    );
  } catch (err) {
    console.error(chalk.red(`Error generating README.md: ${err.message}`));
  }
}

function main() {
  const packages = ['angular', 'react', 'svelte', 'vue2', 'vue3', ''];
  packages.forEach((pkg) => {
    const variables = {
      logo: 'RevoGrid Data Grid',
      description: `Powerful data grid component built with <a href="${stencilJSLink}" target="_blank">StencilJS</a>.`,
      proFeaturesLink:
        '\n  <a href="#revogrid-pro-features">Pro Features</a> •',
    };
    const files = ['banner.md', 'features.md', 'pro.features.md'];
    const outputs = ['README.md'];
    switch (pkg) {
      case 'angular':
        variables.description = `Powerful Angular Data Grid component built on top of <a href="${mainRepoLink}" target="_blank">RevoGrid</a>.`;
        variables.logo = 'Angular Data Grid';
        files.push('usage.deprecated.md', 'angular.usage.md');
        outputs[0] = `packages/${pkg}/README.md`;
        outputs.push(`packages/${pkg}/projects/angular-datagrid/README.md`);
        break;
      case 'react':
        variables.description = `Powerful React Data Grid component built on top of <a href="${mainRepoLink}" target="_blank">RevoGrid</a>.`;
        variables.logo = 'React Data Grid';
        files.unshift('react.title.md');
        files.push(
          'react.cell.md',
          'usage.deprecated.md',
          'react.install.md',
          'react.usage.md',
        );
        outputs[0] = `packages/${pkg}/README.md`;
        break;
      case 'svelte':
        variables.description = `Powerful Svelte Data Grid component built on top of <a href="${mainRepoLink}" target="_blank">RevoGrid</a>.`;
        variables.logo = 'Svelte Data Grid';
        files.push(
          'usage.deprecated.md',
          'svelte.usage.md',
          'svelte-5.usage.md',
        );
        outputs[0] = `packages/${pkg}/README.md`;
        break;
      case 'vue2':
        variables.description = `Powerful Vue 2 Data Grid component built on top of <a href="${mainRepoLink}" target="_blank">RevoGrid</a>.`;
        variables.logo = 'Vue 2 Data Grid';
        files.unshift('vue2.title.md');
        files.push('usage.deprecated.md', 'vue2.usage.md');
        outputs[0] = `packages/${pkg}/README.md`;
        break;
      case 'vue3':
        variables.description = `Powerful Vue 3 Data Grid component built on top of <a href="${mainRepoLink}" target="_blank">RevoGrid</a>.`;
        variables.logo = 'Vue 3 Data Grid';
        files.push('usage.deprecated.md', 'vue3.usage.md');
        outputs[0] = `packages/${pkg}/README.md`;
        break;
      default:
        files.push(
          'framework.md',
          'install.md',
          'install.framework.md',
          'usage.basic.md',
          'js.usage.md',
        );
        break;
    }

    files.push(
      'install.framework.md',
      'version.md',
      'sponsors.md',
      'e2e.md',
      'contribute.md',
      'LICENSE.md',
    );
    outputs.forEach((output) => generateReadme(files, output, variables, pkg));
  });
}

main();
