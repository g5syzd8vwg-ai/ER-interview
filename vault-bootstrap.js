// Single, independent click handler with explicit ES-module diagnostics.
document.addEventListener('DOMContentLoaded', () => {
  const button = document.getElementById('dev-open');
  const message = document.getElementById('dev-message');
  if (!button || !message) return;
  button.addEventListener('click', async (event) => {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    message.textContent = 'Button works. Checking Vault controller…';
    try {
      let opener = window.openDevelopmentWorkspace;
      if (typeof opener !== 'function') {
        message.textContent = 'Main module did not initialize. Loading a diagnostic module copy…';
        try {
          await import('./app.js?diagnostic-click=20261210-5');
        } catch (moduleError) {
          throw new Error('app.js module load failed: ' + (moduleError?.name || 'Error') + ': ' + (moduleError?.message || String(moduleError)));
        }
        opener = window.openDevelopmentWorkspace;
      }
      if (typeof opener !== 'function') throw new Error('app.js loaded but did not register openDevelopmentWorkspace. Check app.js top-level initialization.');
      await opener();
    } catch (error) {
      console.error('Development Vault diagnostic:', error);
      message.textContent = 'Open failed: ' + (error?.message || String(error)) + '. Existing data was not deleted.';
    } finally {
      button.disabled = false;
    }
  });
});
