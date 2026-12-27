package com.gregochr.goldenhour.config;

import com.gregochr.goldenhour.util.LogSanitizer;
import jakarta.servlet.DispatcherType;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.access.AccessDeniedHandlerImpl;
import org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher;
import org.springframework.security.web.util.matcher.AnyRequestMatcher;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.security.web.header.writers.CrossOriginResourcePolicyHeaderWriter.CrossOriginResourcePolicy;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import java.util.ArrayList;
import java.util.List;

/**
 * Spring Security configuration for stateless JWT authentication.
 *
 * <p>All {@code /api/**} endpoints require a valid JWT except {@code /api/auth/**}.
 * CSRF and sessions are disabled — the API is fully stateless. CORS is configured
 * at the Security filter level so that preflight requests are handled before Spring MVC.
 */
@Configuration
@EnableWebSecurity
@EnableMethodSecurity
@RequiredArgsConstructor
public class SecurityConfig {

    private static final Logger LOG = LoggerFactory.getLogger(SecurityConfig.class);

    private final JwtAuthenticationFilter jwtAuthenticationFilter;
    private final RewindFilter rewindFilter;
    private final PasswordChangeRequiredFilter passwordChangeRequiredFilter;

    /** Additional allowed CORS origins (e.g. public production frontend URLs). Comma-separated. */
    @Value("${cors.extra-origins:}")
    private List<String> extraCorsOrigins;

    /**
     * Configures the security filter chain.
     *
     * @param http the {@link HttpSecurity} builder
     * @return the configured {@link SecurityFilterChain}
     * @throws Exception if the configuration fails
     */
    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
        http
                .csrf(AbstractHttpConfigurer::disable)
                .sessionManagement(session ->
                        session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .cors(cors -> cors.configurationSource(corsConfigurationSource()))
                .exceptionHandling(ex -> ex
                        .authenticationEntryPoint((request, response, authException) -> {
                            // Unauthenticated path: the URI and the exception message (which quotes
                            // the offending credential) are whatever the caller sent.
                            LOG.info("⚠ 401 {} — {}", LogSanitizer.sanitize(request.getRequestURI()),
                                    LogSanitizer.sanitize(authException.getMessage()));
                            response.sendError(HttpServletResponse.SC_UNAUTHORIZED, "Unauthorized");
                        })
                        // Ask's 403 keeps Ask's one {error, code} shape; every other path keeps the default
                        // handler. Two mappings are needed: Spring uses a lone mapping for every request.
                        .defaultAccessDeniedHandlerFor(new AskAccessDeniedHandler(),
                                PathPatternRequestMatcher.withDefaults().matcher("/api/ask/**"))
                        .defaultAccessDeniedHandlerFor(new AccessDeniedHandlerImpl(), AnyRequestMatcher.INSTANCE))
                .authorizeHttpRequests(auth -> auth
                        .dispatcherTypeMatchers(DispatcherType.ASYNC).permitAll()
                        .requestMatchers("/api/auth/**").permitAll()
                        .requestMatchers("/api/waitlist").permitAll()
                        .requestMatchers("/actuator/health", "/actuator/health/container").permitAll()
                        .requestMatchers("/h2-console/**").permitAll()
                        .requestMatchers("/v3/api-docs/**").permitAll()
                        // Belt and braces: if the springdoc -ui starter is ever re-added, this still keeps
                        // Swagger UI from being served (springdoc.swagger-ui.enabled is no longer set in prod).
                        .requestMatchers("/swagger-ui/**", "/swagger-ui.html").denyAll()
                        // Ask PhotoCast is Pro and Admin only. In the chain, so the refusal precedes
                        // AskBodyLimitFilter and the flag and admission interceptors.
                        .requestMatchers("/api/ask", "/api/ask/**").hasAnyRole("PRO_USER", "ADMIN")
                        // How a forecast has moved is Pro and Admin only.
                        .requestMatchers("/api/forecast/history").hasAnyRole("PRO_USER", "ADMIN")
                        // A reader's plans for a sunrise or sunset are Pro and Admin only.
                        .requestMatchers("/api/user/plans", "/api/user/plans/**").hasAnyRole("PRO_USER", "ADMIN")
                        // Defence in depth: non-admins are refused at the filter, before argument binding, and
                        // the method-level @PreAuthorize stays as the second layer.
                        .requestMatchers("/api/admin/**").hasRole("ADMIN")
                        .requestMatchers("/api/**").authenticated()
                        .anyRequest().permitAll())
                .addFilterBefore(jwtAuthenticationFilter,
                        UsernamePasswordAuthenticationFilter.class)
                // After JWT authentication so it can read the caller's role: the header is
                // honoured for admins only, and for GET only.
                .addFilterAfter(rewindFilter, JwtAuthenticationFilter.class)
                // Also after JWT authentication: it reads the flag the JWT filter put on the details, and
                // refuses a flagged account everywhere but the endpoints that let it change the password.
                .addFilterAfter(passwordChangeRequiredFilter, JwtAuthenticationFilter.class);

        // Allow H2 console frames in the local profile (sameOrigin framing).
        // Cross-Origin-Resource-Policy: nothing the API serves is loaded by another origin's no-cors
        // request (the app's own browser calls are same-origin through the nginx proxy, and CORS
        // fetches are not subject to CORP), so API responses opt out of cross-origin embedding.
        http.headers(headers -> headers
                .frameOptions(fo -> fo.sameOrigin())
                .crossOriginResourcePolicy(corp -> corp.policy(CrossOriginResourcePolicy.SAME_ORIGIN)));

        return http.build();
    }

    /**
     * Keeps {@link RewindFilter} out of the servlet container's own filter chain. Boot registers
     * every {@code Filter} bean there by default, so a filter that is ALSO added to the security
     * chain runs twice per request — and the outer run, outside the chain, sees no
     * {@code SecurityContext}. {@code OncePerRequestFilter} makes whichever run goes first the
     * only one, which left the rewind's correctness resting on bean ordering (the unordered outer
     * registration sorting after the chain). Disabling the outer registration removes the
     * question: the filter runs once, inside the chain, after authentication.
     *
     * @param rewindFilter the filter the security chain already holds
     * @return a registration that is disabled, which is the point
     */
    @Bean
    public FilterRegistrationBean<RewindFilter> rewindFilterRegistration(RewindFilter rewindFilter) {
        FilterRegistrationBean<RewindFilter> registration = new FilterRegistrationBean<>(rewindFilter);
        registration.setEnabled(false);
        return registration;
    }

    /**
     * Keeps {@link PasswordChangeRequiredFilter} out of the servlet container's own filter chain, for the
     * reason {@link #rewindFilterRegistration} gives: it must run once, inside the security chain, after
     * authentication.
     *
     * @param passwordChangeRequiredFilter the filter the security chain already holds
     * @return a registration that is disabled, which is the point
     */
    @Bean
    public FilterRegistrationBean<PasswordChangeRequiredFilter> passwordChangeRequiredFilterRegistration(
            PasswordChangeRequiredFilter passwordChangeRequiredFilter) {
        FilterRegistrationBean<PasswordChangeRequiredFilter> registration =
                new FilterRegistrationBean<>(passwordChangeRequiredFilter);
        registration.setEnabled(false);
        return registration;
    }

    /**
     * CORS configuration applied at the Spring Security filter level.
     *
     * <p>Must be registered here (not only in {@code WebMvcConfigurer}) so that CORS
     * preflight OPTIONS requests are handled before Spring Security rejects them.
     *
     * @return the {@link CorsConfigurationSource} bean
     */
    @Bean
    public CorsConfigurationSource corsConfigurationSource() {
        CorsConfiguration config = new CorsConfiguration();
        // Allows any localhost port (Vite picks dynamically) and any LAN IP.
        // cors.extra-origin in application-prod.yml adds the public frontend URL.
        List<String> patterns = new ArrayList<>(List.of(
                "http://localhost:*",
                "http://192.168.*.*:*",
                "http://10.*.*.*:*"
        ));
        if (extraCorsOrigins != null) {
            extraCorsOrigins.stream().filter(o -> !o.isBlank()).forEach(patterns::add);
        }
        config.setAllowedOriginPatterns(patterns);
        config.setAllowedMethods(List.of("GET", "POST", "PUT", "DELETE", "OPTIONS"));
        config.setAllowedHeaders(List.of("Authorization", "Content-Type", "Accept", RewindFilter.HEADER));
        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/api/**", config);
        source.registerCorsConfiguration("/actuator/health", config);
        return source;
    }

    /**
     * Provides a BCrypt password encoder for hashing user passwords.
     *
     * @return the {@link PasswordEncoder} bean
     */
    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }
}
