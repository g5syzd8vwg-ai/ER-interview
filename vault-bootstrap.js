// External click bootstrap for the Development Vault.
// This file is intentionally independent from the app.js ES module so a failed module
// load is visible to the user instead of leaving the button apparently inert.
document.addEventListener('DOMContentLoaded', () => {
  const button = document.getElementById('dev-open');
  const message = document.getElementById('dev-message');
  if (!button || !message) return;
  button.addEventListener('click', async (event) => {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    message.textContent = 'Button click received. Checking application module…';
    try {
      if (typeof window.openDevelopmentWorkspace !== 'function') {
        throw new Error('app.js did not initialize. Check the browser Console and the app.js network response. No Vault data was changed.');
      }
      await window.openDevelopmentWorkspace();
    } catch (error) {
      message.textContent = 'Open failed: ' + (error && error.message ? error.message : String(error)) + '. No data was deleted.';
    } finally {
      button.disabled = false;
    }
  });
});
