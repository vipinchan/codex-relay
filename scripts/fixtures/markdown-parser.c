#include "enrmrkd.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
static int enter_block(ENRMRKD_BLOCKTYPE type, void *detail, void *data) { return 0; }
static int leave_block(ENRMRKD_BLOCKTYPE type, void *detail, void *data) { return 0; }
static int enter_span(ENRMRKD_SPANTYPE type, void *detail, void *data) {
  if (type == ENRMRKD_SPAN_STRONG) { fputs("<strong>", stdout); }
  if (type == ENRMRKD_SPAN_CODE) fputs("<code>", stdout);
  return 0;
}
static int leave_span(ENRMRKD_SPANTYPE type, void *detail, void *data) {
  if (type == ENRMRKD_SPAN_STRONG) { fputs("</strong>", stdout); }
  if (type == ENRMRKD_SPAN_CODE) fputs("</code>", stdout);
  return 0;
}
static int text(ENRMRKD_TEXTTYPE type, const ENRMRKD_CHAR *text, ENRMRKD_SIZE size, void *data) {
  fwrite(text, 1, size, stdout); return 0;
}
int main(void) {
  char *input = NULL; size_t size = 0, capacity = 0; int ch;
  while ((ch = getchar()) != EOF) {
    if (size == capacity) { capacity = capacity ? capacity * 2 : 256; input = realloc(input, capacity); if (!input) return 2; }
    input[size++] = (char) ch;
  }
  ENRMRKD_PARSER parser = {0, ENRMRKD_FLAG_NOHTML | ENRMRKD_FLAG_STRIKETHROUGH | ENRMRKD_FLAG_TABLES | ENRMRKD_FLAG_TASKLISTS | ENRMRKD_FLAG_SPOILERS,
    enter_block, leave_block, enter_span, leave_span, text, NULL, NULL};
  int status = enrmrkd_parse(input ? input : "", size, &parser, NULL);
  free(input); return status;
}
