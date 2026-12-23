### Test — encrypted tokens are refused before they are unpacked

Tests pin that a compressed encrypted token, even under the app's own secret, is refused for want of a decryption key. The app was not exposed to the jjwt advisory (Dependabot alert 52), because it sets no decryption key.
