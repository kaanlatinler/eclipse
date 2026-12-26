// Playwright turns the system keyring off. This puts it back, as it is for a real person.
require('electron').app.commandLine.removeSwitch('password-store');
