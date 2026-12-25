package com.gregochr.goldenhour.service.ask;

import com.anthropic.core.JsonValue;
import com.anthropic.models.messages.ToolUseBlock;
import com.fasterxml.jackson.databind.JsonNode;
import com.gregochr.goldenhour.service.ask.AskAnswerParser.Parsed;
import com.gregochr.goldenhour.service.ask.AskToolArguments.BadArguments;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.List;

/**
 * Answers one {@code tool_use} block of {@link ClaudeAskEngine}'s loop: the model's name and arguments are
 * untrusted, so an unknown tool or unreadable arguments become an error result and never an exception.
 */
final class AskToolCalls {

    /** The engine's logger: these lines are the engine's. */
    private static final Logger LOG = LoggerFactory.getLogger(ClaudeAskEngine.class);

    private AskToolCalls() {
    }

    /** Runs one non-terminal tool call; an unknown tool or unreadable arguments is an error result. */
    static AskToolResult<?> dispatch(ToolUseBlock block, AskTools tools, List<AskTools.ToolCall> trace) {
        String name = block.name();
        int before = tools.trace().size();
        AskToolResult<?> result;
        try {
            JsonNode input = toNode(block._input());
            result = switch (name) {
                case AskToolSchemas.LIST_WINDOWS -> tools.listWindows();
                case AskToolSchemas.RANK_SPOTS -> tools.rankSpots(AskToolArguments.rankSpots(input));
                case AskToolSchemas.LOOK_UP_PLACE -> tools.lookUpPlace(AskToolArguments.lookUpPlace(input));
                case AskToolSchemas.RANK_NIGHT_SPOTS ->
                        tools.rankNightSpots(AskToolArguments.rankNightSpots(input));
                case AskToolSchemas.GET_HOT_TOPICS -> tools.getHotTopics(AskToolArguments.hotTopics(input));
                case AskToolSchemas.GET_COMING_UP -> tools.getComingUp(AskToolArguments.comingUp(input));
                default -> AskToolResult.error("Unknown tool '" + clip(name) + "'. The tools are "
                        + AskToolSchemas.LIST_WINDOWS + ", " + AskToolSchemas.RANK_SPOTS + ", "
                        + AskToolSchemas.LOOK_UP_PLACE + ", " + AskToolSchemas.RANK_NIGHT_SPOTS + ", "
                        + AskToolSchemas.GET_HOT_TOPICS + ", "
                        + AskToolSchemas.GET_COMING_UP + " and " + AskToolSchemas.SUBMIT_ANSWER + ".");
            };
        } catch (BadArguments e) {
            result = AskToolResult.error(e.getMessage());
        } catch (RuntimeException e) {
            LOG.warn("[ASK] Tool {} threw: {}", clip(name), e.toString());
            result = AskToolResult.error("The tool could not be run.");
        }
        List<AskTools.ToolCall> recorded = tools.trace();
        if (recorded.size() > before) {
            trace.addAll(recorded.subList(before, recorded.size()));
        } else {
            trace.add(new AskTools.ToolCall(clip(name), true, 0));
        }
        return result;
    }

    /** Reads, parses and validates the model's {@code submit_answer}; ends the conversation. */
    static AskRun submit(ToolUseBlock block, AskConversation conversation, int turns,
            List<AskTools.ToolCall> trace) {
        Parsed parsed = AskAnswerParser.parse(toNode(block._input()));
        if (!parsed.ok()) {
            return conversation.rejectSubmission(parsed.error(), turns, trace);
        }
        return conversation.submit(parsed.raw(), turns, trace);
    }

    /** A tool input as a JSON tree; null when it cannot be read as JSON, which no tool accepts. */
    private static JsonNode toNode(JsonValue input) {
        if (input == null) {
            return null;
        }
        try {
            return input.convert(JsonNode.class);
        } catch (RuntimeException e) {
            return null;
        }
    }

    /** A model-supplied name, bounded so it cannot flood a log line or an error result. */
    private static String clip(String text) {
        if (text == null) {
            return "";
        }
        if (text.length() <= 40) {
            return text;
        }
        // Never end on half of a surrogate pair.
        int end = Character.isHighSurrogate(text.charAt(39)) ? 39 : 40;
        return text.substring(0, end) + "…";
    }
}
