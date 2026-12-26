### Fixed — Maven wrapper 3.4.0, without the leftover jar that broke it

`backend/.mvn/wrapper/maven-wrapper.jar` was left over from wrapper 3.3.2. The `only-script` wrapper does not
need it, but 3.4.0's `mvnw` runs it as its installer when it is there, so `./mvnw` failed with
`ClassNotFoundException` on any machine without a cached Maven. The jar is deleted and git-ignored, the wrapper
moves to 3.4.0, and a shell test fails if a jar is tracked again.
