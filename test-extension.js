// Test script to verify extension installation and activation
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

console.log('=== EDW Copilot Extension Diagnostic ===\n');

// 1. Check if extension is installed
console.log('1. Checking if extension is installed...');
try {
  const extensions = execSync('code --list-extensions --show-versions', { encoding: 'utf8' });
  const edwExtension = extensions.split('\n').find(line => line.includes('edw-copilot'));
  if (edwExtension) {
    console.log('   ✓ Extension found:', edwExtension);
  } else {
    console.log('   ✗ Extension not found!');
    process.exit(1);
  }
} catch (error) {
  console.log('   ✗ Error checking extensions:', error.message);
  process.exit(1);
}

// 2. Check if built files exist
console.log('\n2. Checking if built files exist...');
const buildFiles = [
  'out/extension-minimal.js',
  'out/extension-minimal.js.map'
];

buildFiles.forEach(file => {
  const fullPath = path.join(__dirname, file);
  if (fs.existsSync(fullPath)) {
    const stats = fs.statSync(fullPath);
    console.log(`   ✓ ${file} (${(stats.size / 1024).toFixed(2)} KB)`);
  } else {
    console.log(`   ✗ ${file} not found!`);
  }
});

// 3. Check package.json configuration
console.log('\n3. Checking package.json configuration...');
const packageJson = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));
console.log('   - Main entry:', packageJson.main);
console.log('   - Activation events:', packageJson.activationEvents);
console.log('   - Commands defined:', packageJson.contributes.commands.length);

// 4. Check if the minimal extension can be loaded
console.log('\n4. Checking extension code...');
try {
  const extensionPath = path.join(__dirname, 'out/extension-minimal.js');
  if (fs.existsSync(extensionPath)) {
    const content = fs.readFileSync(extensionPath, 'utf8');
    console.log('   - File size:', (content.length / 1024).toFixed(2), 'KB');
    console.log('   - Contains activate function:', content.includes('activate'));
    console.log('   - Contains deactivate function:', content.includes('deactivate'));
    console.log('   - Contains command registrations:', content.includes('registerCommand'));
  }
} catch (error) {
  console.log('   ✗ Error reading extension file:', error.message);
}

console.log('\n=== Next Steps ===');
console.log('1. Reload VS Code window (Ctrl+R or Cmd+R)');
console.log('2. Open Command Palette (Ctrl+Shift+P)');
console.log('3. Type "Developer: Show Running Extensions"');
console.log('4. Look for "edw-copilot" in the list');
console.log('5. If not running, check "Help > Toggle Developer Tools" Console tab for errors');
console.log('\nAlternatively:');
console.log('- Open a SQL file');
console.log('- Press Ctrl+Shift+A (or Cmd+Shift+A on Mac)');
console.log('- You should see a message with SQL character count');
