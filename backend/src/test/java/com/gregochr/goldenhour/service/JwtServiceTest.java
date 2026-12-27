package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.config.JwtProperties;
import com.gregochr.goldenhour.entity.UserRole;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.Jwe;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.UnsupportedJwtException;
import io.jsonwebtoken.io.CompressionAlgorithm;
import io.jsonwebtoken.security.Keys;
import io.jsonwebtoken.security.SignatureException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.ValueSource;

import javax.crypto.Mac;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Unit tests for {@link JwtService}.
 */
class JwtServiceTest {

    /** A deterministic 256-bit Base64-encoded secret for tests. */
    private static final String TEST_SECRET =
            Base64.getEncoder().encodeToString("test-secret-key-for-testing-only-32".getBytes());

    /** Exactly 256 bits, so the same bytes can serve as a direct ({@code dir}) content encryption key. */
    private static final byte[] ENCRYPTION_SIZED_SECRET =
            "test-secret-key-of-exactly-32-by".getBytes(StandardCharsets.UTF_8);

    private JwtService jwtService;

    @BeforeEach
    void setUp() {
        JwtProperties props = new JwtProperties();
        props.setSecret(TEST_SECRET);
        props.setAccessTokenExpiryHours(24);
        props.setRefreshTokenExpiryDays(30);
        jwtService = new JwtService(props);
    }

    @Test
    @DisplayName("Generated access token contains correct subject claim")
    void generateAccessToken_containsCorrectSubject() {
        String token = jwtService.generateAccessToken("alice", UserRole.LITE_USER);
        assertThat(jwtService.extractUsername(token)).isEqualTo("alice");
    }

    @Test
    @DisplayName("Generated access token contains correct role claim")
    void generateAccessToken_containsCorrectRole() {
        String token = jwtService.generateAccessToken("alice", UserRole.ADMIN);
        assertThat(JwtTestClaims.roleOf(token)).isEqualTo(UserRole.ADMIN);
    }

    @Test
    @DisplayName("A token issued for an account carries its id as uid and its credential version as cv")
    void generateAccessToken_boundToTheAccountAndItsCredentialVersion() {
        String token = jwtService.generateAccessToken("alice", UserRole.PRO_USER, 4_000_000_000L, 7L);

        assertThat(jwtService.extractUserId(token)).isEqualTo(4_000_000_000L);
        assertThat(jwtService.extractCredentialsVersion(token)).isEqualTo(7L);
        assertThat(jwtService.extractUsername(token)).isEqualTo("alice");
        assertThat(JwtTestClaims.roleOf(token)).isEqualTo(UserRole.PRO_USER);
    }

    @Test
    @DisplayName("A version of zero is still a cv claim — a never-changed row's token is not 'legacy'")
    void generateAccessToken_versionZeroIsStillAClaim() {
        String token = jwtService.generateAccessToken("alice", UserRole.LITE_USER, 9L, 0L);

        assertThat(jwtService.extractCredentialsVersion(token)).isEqualTo(0L);
    }

    @Test
    @DisplayName("A token in the pre-credential-version shape has NO uid and NO cv (null, not zero)")
    void generateAccessToken_legacyShapeCarriesNeitherClaim() {
        String token = jwtService.generateAccessToken("alice", UserRole.LITE_USER);

        assertThat(jwtService.extractUserId(token)).isNull();
        assertThat(jwtService.extractCredentialsVersion(token)).isNull();
        assertThat(jwtService.validateToken(token)).isTrue();
    }

    @Test
    @DisplayName("Valid token passes validation")
    void validateToken_validToken_returnsTrue() {
        String token = jwtService.generateAccessToken("alice", UserRole.LITE_USER);
        assertThat(jwtService.validateToken(token)).isTrue();
    }

    @Test
    @DisplayName("Malformed token fails validation")
    void validateToken_malformedToken_returnsFalse() {
        assertThat(jwtService.validateToken("this.is.not.a.jwt")).isFalse();
    }

    @Test
    @DisplayName("Empty string fails validation")
    void validateToken_emptyString_returnsFalse() {
        assertThat(jwtService.validateToken("")).isFalse();
    }

    @Test
    @DisplayName("Token signed with a different key fails validation")
    void validateToken_wrongKey_returnsFalse() {
        String wrongSecret = Base64.getEncoder()
                .encodeToString("completely-different-secret-key!!".getBytes());
        JwtProperties wrongProps = new JwtProperties();
        wrongProps.setSecret(wrongSecret);
        wrongProps.setAccessTokenExpiryHours(1);
        wrongProps.setRefreshTokenExpiryDays(1);
        JwtService otherService = new JwtService(wrongProps);

        String tokenFromOther = otherService.generateAccessToken("alice", UserRole.LITE_USER);
        assertThat(jwtService.validateToken(tokenFromOther)).isFalse();
    }

    @Test
    @DisplayName("hashToken produces a 64-character lowercase hex string")
    void hashToken_producesCorrectLength() {
        String hash = jwtService.hashToken("some-refresh-token-value");
        assertThat(hash).hasSize(64);
        assertThat(hash).matches("[0-9a-f]+");
    }

    @Test
    @DisplayName("hashToken is deterministic — same input produces same output")
    void hashToken_isDeterministic() {
        String token = "my-refresh-token";
        assertThat(jwtService.hashToken(token)).isEqualTo(jwtService.hashToken(token));
    }

    @Test
    @DisplayName("generateRefreshToken produces a non-blank string")
    void generateRefreshToken_producesNonBlankValue() {
        String refresh = jwtService.generateRefreshToken();
        assertThat(refresh).isNotBlank();
    }

    @Test
    @DisplayName("extractExpiry returns a non-null Date")
    void extractExpiry_returnsNonNullDate() {
        String token = jwtService.generateAccessToken("bob", UserRole.LITE_USER);
        assertThat(jwtService.extractExpiry(token)).isNotNull();
    }

    @Test
    @DisplayName("extractIssuedAt returns an Instant close to now")
    void extractIssuedAt_returnsInstantCloseToNow() {
        Instant before = Instant.now().minusSeconds(1);
        String token = jwtService.generateAccessToken("alice", UserRole.ADMIN);
        Instant issuedAt = jwtService.extractIssuedAt(token);

        assertThat(issuedAt).isNotNull();
        assertThat(issuedAt).isAfterOrEqualTo(before);
        assertThat(issuedAt).isBeforeOrEqualTo(Instant.now().plusSeconds(1));
    }

    @Test
    @DisplayName("Access token expiry is approximately 24 hours from now")
    void generateAccessToken_expiryIsApproximately24HoursFromNow() {
        Instant before = Instant.now().plus(23, ChronoUnit.HOURS);
        Instant after = Instant.now().plus(25, ChronoUnit.HOURS);

        String token = jwtService.generateAccessToken("alice", UserRole.LITE_USER);
        Instant expiry = jwtService.extractExpiry(token).toInstant();

        assertThat(expiry).isAfter(before);
        assertThat(expiry).isBefore(after);
    }

    @ParameterizedTest(name = "role claim round-trips {0}")
    @EnumSource(UserRole.class)
    @DisplayName("the access token carries the correct role for every role value")
    void accessToken_roleClaim_roundTripsAllRoles(UserRole role) {
        String token = jwtService.generateAccessToken("alice", role);
        assertThat(JwtTestClaims.roleOf(token)).isEqualTo(role);
    }

    @Test
    @DisplayName("generateRefreshToken produces a UUID-format string")
    void generateRefreshToken_isUuidFormat() {
        Pattern uuid = Pattern.compile(
                "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$");
        String refresh = jwtService.generateRefreshToken();
        assertThat(refresh).matches(uuid);
    }

    @Test
    @DisplayName("Two calls to generateRefreshToken produce different tokens")
    void generateRefreshToken_producesUniqueValues() {
        assertThat(jwtService.generateRefreshToken())
                .isNotEqualTo(jwtService.generateRefreshToken());
    }

    @Test
    @DisplayName("hashToken produces the known SHA-256 hex digest for 'hello'")
    void hashToken_knownInput_producesKnownOutput() {
        // echo -n "hello" | sha256sum → 2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824
        assertThat(jwtService.hashToken("hello"))
                .isEqualTo("2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824");
    }

    @Test
    @DisplayName("Two different tokens produce different hashes")
    void hashToken_differentInputs_produceDifferentHashes() {
        assertThat(jwtService.hashToken("token-a"))
                .isNotEqualTo(jwtService.hashToken("token-b"));
    }

    @Test
    @DisplayName("validateToken returns false for null input")
    void validateToken_nullInput_returnsFalse() {
        assertThat(jwtService.validateToken(null)).isFalse();
    }

    @ParameterizedTest(name = "a {0}-compressed JWE under the app's own secret is refused")
    @ValueSource(strings = {"GZIP", "DEF"})
    @DisplayName("an encrypted token is refused before it is decrypted or unpacked, even under the app's own key")
    void compressedEncryptedToken_refusedForWantOfADecryptionKey(String zip) {
        CompressionAlgorithm compression = "GZIP".equals(zip) ? Jwts.ZIP.GZIP : Jwts.ZIP.DEF;
        SecretKey key = Keys.hmacShaKeyFor(ENCRYPTION_SIZED_SECRET);
        String token = Jwts.builder()
                .subject("alice")
                .claim("padding", "a".repeat(8_192))
                .compressWith(compression)
                .encryptWith(key, Jwts.ENC.A128CBC_HS256)
                .compact();
        // Control: the token is well formed and really compressed, so the refusal below is not about its shape.
        Jwe<Claims> opened = Jwts.parser().decryptWith(key).build().parseEncryptedClaims(token);
        assertThat(opened.getHeader().getCompressionAlgorithm()).isEqualTo(zip);
        assertThat(opened.getPayload().getSubject()).isEqualTo("alice");
        JwtService service = serviceWithSecret(ENCRYPTION_SIZED_SECRET);

        assertThat(service.validateToken(token)).isFalse();
        // validateToken hides the cause; extractUsername parses the same way and lets it through.
        // The message matters, not only the type: with a decryption key the parser unpacks the token first and
        // then throws the same type ("Unexpected Claims JWE."), and validateToken is still false.
        assertThatThrownBy(() -> service.extractUsername(token))
                .isExactlyInstanceOf(UnsupportedJwtException.class)
                .hasMessageContaining("unable to locate")
                .hasNoCause();
    }

    @Test
    @DisplayName("a compressed signed token with a wrong signature is refused before it is unpacked")
    void compressedSignedToken_wrongSignature_refusedBeforeUnpacking() {
        JwtService service = serviceWithSecret(ENCRYPTION_SIZED_SECRET);
        byte[] otherSecret = "completely-different-secret-key!".getBytes(StandardCharsets.UTF_8);
        String forged = compressedTokenWithUnreadablePayload(otherSecret);
        // Control: correctly signed, the same payload gets as far as unpacking and fails there.
        String correctlySigned = compressedTokenWithUnreadablePayload(ENCRYPTION_SIZED_SECRET);
        assertThatThrownBy(() -> service.extractUsername(correctlySigned))
                .isNotInstanceOf(SignatureException.class)
                .hasStackTraceContaining("GZIPInputStream");

        assertThat(service.validateToken(forged)).isFalse();
        assertThatThrownBy(() -> service.extractUsername(forged)).isInstanceOf(SignatureException.class);
    }

    private static JwtService serviceWithSecret(byte[] secret) {
        JwtProperties props = new JwtProperties();
        props.setSecret(Base64.getEncoder().encodeToString(secret));
        props.setAccessTokenExpiryHours(24);
        props.setRefreshTokenExpiryDays(30);
        return new JwtService(props);
    }

    /** A HS256 token whose header says GZIP over bytes that are not GZIP, signed by hand with {@code secret}. */
    private static String compressedTokenWithUnreadablePayload(byte[] secret) {
        Base64.Encoder url = Base64.getUrlEncoder().withoutPadding();
        byte[] header = "{\"alg\":\"HS256\",\"zip\":\"GZIP\"}".getBytes(StandardCharsets.UTF_8);
        String signingInput = url.encodeToString(header)
                + "." + url.encodeToString("not gzip data".getBytes(StandardCharsets.UTF_8));
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret, "HmacSHA256"));
            byte[] signature = mac.doFinal(signingInput.getBytes(StandardCharsets.US_ASCII));
            return signingInput + "." + url.encodeToString(signature);
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException(ex);
        }
    }
}
