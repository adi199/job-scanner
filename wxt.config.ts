import { defineConfig } from 'wxt';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'Resume Match',
    description: 'Shows how well your resume matches the LinkedIn job you are viewing.',
    // Minimal permissions: the current tab only on click, no standing access to any site.
    permissions: ['activeTab', 'scripting', 'storage'],
    // Only to talk to the Vercel AI Gateway.
    host_permissions: ['https://ai-gateway.vercel.sh/*'],
  },
});
