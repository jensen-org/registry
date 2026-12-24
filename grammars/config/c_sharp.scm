((invocation_expression function: (member_access_expression) @_reader arguments: (argument_list . (argument (string_literal . (string_literal_content) @config.key .)))) @config.read
  (#any-of? @_reader "Environment.GetEnvironmentVariable" "System.Environment.GetEnvironmentVariable")
  (#match? @config.key "^[A-Za-z_][A-Za-z0-9_.-]*$"))
((binary_expression left: (invocation_expression function: (member_access_expression) @_reader arguments: (argument_list . (argument (string_literal . (string_literal_content) @config.key .)))) @config.read operator: "??") @config.default
  (#any-of? @_reader "Environment.GetEnvironmentVariable" "System.Environment.GetEnvironmentVariable")
  (#match? @config.key "^[A-Za-z_][A-Za-z0-9_.-]*$"))
