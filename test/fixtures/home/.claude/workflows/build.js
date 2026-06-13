export const meta = {
  name: 'build',
  description: 'Build and verify the project',
  phases: [{ title: 'Compile' }, { title: 'Test' }],
};

phase('Compile');
await agent('compile the project');
phase('Test');
await agent('run the tests');
