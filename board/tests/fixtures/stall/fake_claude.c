/* A fake claude pane for the stall watch's real run (board/tests/test_stall_watch_real.py). Built as `claude`, so tmux's
   pane_current_command reads claude. `claude LOG` draws a frozen spinner row above the input box, logs the first key it
   reads (raw mode) as `key:<hex>`, redraws from the spinner row down as a ready prompt, then logs the next line it reads as `line:<text>`.
   `claude LOG ready` only draws the ready prompt (the lead's pane). */
#include <stdio.h>
#include <string.h>
#include <termios.h>
#include <unistd.h>

static const char *RULE = "────────────────────────────────────────";

int main(int argc, char **argv) {
    FILE *log = fopen(argv[1], "a");
    struct termios cooked, raw;
    char line[512];
    int c;
    if (argc > 2) {
        printf("⏺ Waiting for the queue\n\n%s\n❯ \n%s\n", RULE, RULE);
        fflush(stdout);
        sleep(600);
        return 0;
    }
    tcgetattr(0, &cooked);
    raw = cooked;
    raw.c_lflag &= ~(ICANON | ECHO);
    tcsetattr(0, TCSANOW, &raw);
    printf("⏺ Reading the diff\n\n✽ Nesting… (16h 21m · ↓ 21.0k tokens · thinking)\n\n%s\n❯ \n%s\n", RULE, RULE);
    fflush(stdout);
    c = getchar();
    fprintf(log, "key:%02x\n", c & 0xff);
    fflush(log);
    tcsetattr(0, TCSANOW, &cooked);
    printf("\033[5A\r\033[J  ⎿  Interrupted by user\n\n%s\n❯ ", RULE);   /* in place, from the spinner row down */
    fflush(stdout);
    if (fgets(line, sizeof line, stdin)) {
        line[strcspn(line, "\r\n")] = 0;
        fprintf(log, "line:%s\n", line);
        fflush(log);
    }
    sleep(600);
    return 0;
}
