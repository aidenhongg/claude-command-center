export const meta = {
  name: 'qa',
  description: 'QA the site and fix bugs found',
  phases: [{ title: 'Test' }, { title: 'Fix' }],
};

phase('Test');
await agent('run the QA suite');
phase('Fix');
await agent('fix the bugs found');
