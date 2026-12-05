package com.gregochr.goldenhour.model;

import com.gregochr.goldenhour.entity.ApiCallLogEntity;
import com.gregochr.goldenhour.entity.ServiceName;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The admin-facing view of an {@code api_call_log} row carries Anthropic's request ID beside the error type.
 */
class ApiCallLogDtoTest {

    @Test
    @DisplayName("from() copies the request ID, the error type and the status")
    void from_copiesRequestId() {
        ApiCallLogEntity entity = ApiCallLogEntity.builder()
                .service(ServiceName.ANTHROPIC)
                .succeeded(false)
                .errorType("anthropic_400_contract_spend_limit_reached")
                .requestId("req_011CXabc")
                .statusCode(400)
                .build();

        ApiCallLogDto dto = ApiCallLogDto.from(entity);

        assertThat(dto.requestId()).isEqualTo("req_011CXabc");
        assertThat(dto.errorType()).isEqualTo("anthropic_400_contract_spend_limit_reached");
        assertThat(dto.statusCode()).isEqualTo(400);
    }

    @Test
    @DisplayName("from() leaves the request ID null for a row that has none")
    void from_withoutRequestId_isNull() {
        ApiCallLogDto dto = ApiCallLogDto.from(ApiCallLogEntity.builder().service(ServiceName.OPEN_METEO_FORECAST)
                .succeeded(true).build());

        assertThat(dto.requestId()).isNull();
    }
}
